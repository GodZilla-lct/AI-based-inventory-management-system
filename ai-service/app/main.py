"""StockSense AI service: sales forecasts from the random forest, and the assistant.

    uvicorn app.main:app --port 8001
"""
import logging
from contextlib import asynccontextmanager
from datetime import date
from typing import Literal

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
from pydantic import BaseModel, Field
from pymongo.errors import PyMongoError

from .assistant.llm import OllamaLLM
from .assistant.service import Assistant, _jsonable
from .config import Settings
from .db import check_readonly, connect
from .forecaster import HISTORY_DAYS, MAX_HORIZON, PRODUCT_BY_CODE, ForecastError, Forecaster
from .security import Scope, decode_service_token, require_scope

log = logging.getLogger("ai-service")
state: dict = {}


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = getattr(app.state, "settings", None) or Settings()
    app.state.settings = settings
    try:
        state["forecaster"] = Forecaster()
    except FileNotFoundError as err:
        state["error"] = f"model not found ({err.filename}); run python ml/train.py"
    except (OSError, RuntimeError) as err:
        state["error"] = f"forecast history could not be built ({err}); run python ml/train.py"
    client, db = connect(settings.mongo_uri)
    state["mongo"] = client
    try:
        state["db_check"] = check_readonly(client)
    except PyMongoError as err:
        state["db_check"] = {"readonly": None, "user": None, "detail": f"MongoDB not reachable: {err}"}
    if settings.require_readonly_db and state["db_check"]["readonly"] is not True:
        raise RuntimeError(f"AI_REQUIRE_READONLY_DB is on but {state['db_check']['detail']}")
    llm = OllamaLLM(settings.ollama_url, settings.ollama_model, settings.ollama_timeout_s)
    state["llm"] = llm
    app.state.assistant = Assistant(db, llm, state.get("forecaster"), settings.log_path)
    yield
    client.close()
    state.clear()


app = FastAPI(title="StockSense AI service", version="0.2.0", lifespan=lifespan)


class HistoryPoint(BaseModel):
    date: date
    units: float = Field(ge=0)


class PredictRequest(BaseModel):
    product_code: str = Field(examples=["FH-BS"])
    location: Literal["ALL", "GLB", "GRT"] = "ALL"
    start_date: date | None = Field(None, description="First day to forecast. Defaults to the day after the history ends.")
    days: int = Field(28, ge=1, le=MAX_HORIZON)
    history: list[HistoryPoint] | None = Field(
        None, description=f"Daily units sold at one shop, at least {HISTORY_DAYS} consecutive days. "
                          "Leave out to use the history the model was trained on.")


def forecaster() -> Forecaster:
    if "forecaster" not in state:
        raise HTTPException(503, state.get("error", "model is loading"))
    return state["forecaster"]


@app.get("/health")
def health():
    f = state.get("forecaster")
    llm = state.get("llm")
    return {
        "status": "ok" if f else "degraded",
        "model_loaded": f is not None,
        "trained_at": f.trained_at if f else None,
        "history_end": str(f.data_end) if f else None,
        "max_horizon_days": MAX_HORIZON,
        "error": state.get("error"),
        "database": state.get("db_check"),
        "llm": {"model": llm.name, **llm.available()} if isinstance(llm, OllamaLLM) else None,
    }


def predict_guard(request: Request, authorization: str = Header("")):
    """/predict needs a service token once AI_SHARED_SECRET is set."""
    secret = request.app.state.settings.shared_secret
    if secret:
        if not authorization.startswith("Bearer "):
            raise HTTPException(401, "missing service token")
        decode_service_token(authorization[7:], secret)


@app.get("/products")
def products():
    return [{"code": c, "name": n, "category": cat, "gender": g, "season": s}
            for c, n, cat, g, s in PRODUCT_BY_CODE.values()]


@app.post("/predict", dependencies=[Depends(predict_guard)])
def predict(req: PredictRequest):
    history = [(h.date, h.units) for h in req.history] if req.history is not None else None
    try:
        return forecaster().forecast(req.product_code.upper(), req.location, req.start_date, req.days, history)
    except ForecastError as err:
        raise HTTPException(422, str(err)) from err


# --- assistant -----------------------------------------------------------------------------

class Turn(BaseModel):
    role: Literal["user", "assistant"]
    text: str = Field(max_length=4000)
    template: str | None = None
    params: dict | None = None


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=500)
    history: list[Turn] = Field(default_factory=list, max_length=20,
                                description="Earlier turns of this conversation, loaded by the backend from its own database")


def assistant(request: Request) -> Assistant:
    return request.app.state.assistant


@app.post("/chat")
def chat(req: ChatRequest, scope: Scope = Depends(require_scope), bot: Assistant = Depends(assistant)):
    if not scope.can("chat:use"):
        raise HTTPException(403, "this role cannot use the assistant")
    try:
        return bot.answer(req.message.strip(), scope, [t.model_dump() for t in req.history])
    except PyMongoError as err:
        log.exception("database error")
        raise HTTPException(503, f"database not reachable: {err.__class__.__name__}") from err


def _insight(bot: Assistant, name: str, scope: Scope, **params):
    try:
        r = bot.run_template(name, scope, **params)
    except PyMongoError as err:
        raise HTTPException(503, f"database not reachable: {err.__class__.__name__}") from err
    if r.outcome == "denied":
        raise HTTPException(403, r.summary)
    return {"outcome": r.outcome, "summary": r.summary, "data": _jsonable(r.data), "sources": r.sources}


@app.get("/insights/forecast")
def insights_forecast(product: str | None = None, location: Literal["GLB", "GRT"] | None = None,
                      days: int = Query(28, ge=7, le=90), scope: Scope = Depends(require_scope),
                      bot: Assistant = Depends(assistant)):
    """Forecast for one product, or the products rising and falling most when product is left out."""
    return _insight(bot, "sales_forecast", scope, product=product, location=location, days=days)


@app.get("/insights/reorder")
def insights_reorder(location: Literal["GLB", "GRT"] | None = None, days: int = Query(28, ge=7, le=90),
                     scope: Scope = Depends(require_scope), bot: Assistant = Depends(assistant)):
    """Products whose stock will not cover the forecast demand plus minimum stock."""
    return _insight(bot, "reorder_suggestions", scope, location=location, days=days)
