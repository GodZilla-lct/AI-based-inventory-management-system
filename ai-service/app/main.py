"""StockSense AI service: sales forecasts from the random forest.

    uvicorn app.main:app --port 8001
"""
from contextlib import asynccontextmanager
from datetime import date
from typing import Literal

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from .forecaster import HISTORY_DAYS, MAX_HORIZON, PRODUCT_BY_CODE, ForecastError, Forecaster

state: dict = {}


@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        state["forecaster"] = Forecaster()
    except FileNotFoundError as err:
        state["error"] = f"model not found ({err.filename}); run python ml/train.py"
    yield
    state.clear()


app = FastAPI(title="StockSense AI service", version="0.1.0", lifespan=lifespan)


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
    return {
        "status": "ok" if f else "degraded",
        "model_loaded": f is not None,
        "trained_at": f.trained_at if f else None,
        "history_end": str(f.data_end) if f else None,
        "max_horizon_days": MAX_HORIZON,
        "error": state.get("error"),
    }


@app.get("/products")
def products():
    return [{"code": c, "name": n, "category": cat, "gender": g, "season": s}
            for c, n, cat, g, s in PRODUCT_BY_CODE.values()]


@app.post("/predict")
def predict(req: PredictRequest):
    history = [(h.date, h.units) for h in req.history] if req.history is not None else None
    try:
        return forecaster().forecast(req.product_code.upper(), req.location, req.start_date, req.days, history)
    except ForecastError as err:
        raise HTTPException(422, str(err)) from err
