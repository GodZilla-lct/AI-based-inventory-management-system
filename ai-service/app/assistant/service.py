"""One chat turn: question -> template -> read-only query -> Qwen explains -> grounding check -> log."""
import json
import logging
import time
from datetime import datetime, timezone
from pathlib import Path

from bson import ObjectId

from . import intent as intent_mod
from .catalog import Catalog
from .grounding import ungrounded_numbers
from .llm import LLM, LLMError
from .templates import TEMPLATES, Ctx, Result

log = logging.getLogger("assistant")

SYSTEM_PROMPT = """You are StockSense Assistant for a clothing brand in Pakistan.
Answer the user's question using ONLY the facts in DATA. Rules:
- Use only numbers that appear in DATA. Never estimate, add up or invent other numbers.
- Money is in Pakistani rupees: write it as Rs 12,500.
- If DATA does not answer the question, say you could not find that in the system.
- Forecasts are estimates from a model: say "expected" or "about", never "will".
- Two to four short sentences, plain English, no markdown tables, no JSON."""


def _jsonable(value):
    if isinstance(value, ObjectId):
        return str(value)
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, dict):
        return {k: _jsonable(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_jsonable(v) for v in value]
    return value


class Assistant:
    def __init__(self, db, llm: LLM | None, forecaster=None, log_path: str | None = None):
        self.db = db
        self.llm = llm
        self.forecaster = forecaster
        self.log_path = Path(log_path) if log_path else None
        self._catalog: Catalog | None = None

    @property
    def catalog(self) -> Catalog:
        if self._catalog is None or self._catalog.stale():
            self._catalog = Catalog.load(self.db)
        return self._catalog

    def run_template(self, name: str, scope, **params) -> Result:
        """Runs one template directly (used by the Insights endpoints)."""
        cat = self.catalog
        ents = intent_mod.Entities(product=cat.match_product(params.get("product")),
                                   location=cat.location_by_code(params.get("location")), days=params.get("days"))
        if params.get("product") and not ents.product:
            return Result(name, "not_found", summary=f"No product matches {params['product']}.")
        return self._execute(name, scope, ents)

    def _execute(self, name: str, scope, ents) -> Result:
        tpl = TEMPLATES[name]
        if not tpl.allowed(scope):
            return Result(name, "denied", summary="Your role does not have access to that information.")
        return tpl.run(Ctx(self.db, self.catalog, scope, self.forecaster), ents)

    def answer(self, question: str, scope, history: list[dict]) -> dict:
        t0 = time.perf_counter()
        allowed = [n for n, t in TEMPLATES.items() if t.allowed(scope)]
        picked = intent_mod.pick(question, self.catalog, allowed, history, self.llm)
        result = self._execute(picked.template, scope, picked.entities)

        reply, grounded, llm_ms, used_llm, bad = result.summary, True, None, False, []
        if result.outcome == "ok" and result.template != "help" and self.llm is not None:
            try:
                t = time.perf_counter()
                text = self._explain(question, result, history)
                llm_ms = round((time.perf_counter() - t) * 1000)
                bad = ungrounded_numbers(text, result.data, question)
                if text.strip() and not bad:
                    reply, used_llm = text.strip(), True
                else:
                    grounded = False  # model added numbers that are not in the data: use the plain sentence
            except LLMError as err:
                log.warning("LLM unavailable, using template summary: %s", err)

        e = picked.entities
        params = {"product_code": e.product["code"] if e.product else None,
                  "location_code": e.location["code"] if e.location else None,
                  "size": e.size, "color": e.color, "days": e.days}
        turn = {
            "reply": reply,
            "template": result.template,
            "params": params,
            "picked_by": picked.picked_by,
            "outcome": result.outcome,
            "data": _jsonable(result.data),
            "sources": result.sources,
            "grounded": grounded,
            "answered_by": self.llm.name if used_llm else "template",
            "trace": {"query": _jsonable(result.query), "ungrounded_numbers": bad, "llm_ms": llm_ms,
                      "total_ms": round((time.perf_counter() - t0) * 1000)},
        }
        self._log(question, scope, turn)
        return turn

    def _explain(self, question: str, result: Result, history: list[dict]) -> str:
        messages = [{"role": "system", "content": SYSTEM_PROMPT}]
        for h in history[-6:]:
            messages.append({"role": "assistant" if h["role"] == "assistant" else "user", "content": h["text"][:500]})
        data = json.dumps(_jsonable(result.data), ensure_ascii=False)
        messages.append({"role": "user", "content": f"QUESTION: {question}\n\nDATA ({result.template}): {data}\n\n"
                                                    f"A correct plain answer would be: {result.summary}"})
        return self.llm.chat(messages)

    def _log(self, question: str, scope, turn: dict) -> None:
        if not self.log_path:
            return
        row = {"at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "user": scope.user_id, "role": scope.role,
               "question": question, **{k: turn[k] for k in ("template", "params", "picked_by", "outcome", "grounded",
                                                            "answered_by", "reply", "data")},
               "query": turn["trace"]["query"], "ungrounded_numbers": turn["trace"]["ungrounded_numbers"],
               "llm_ms": turn["trace"]["llm_ms"], "total_ms": turn["trace"]["total_ms"]}
        try:
            self.log_path.parent.mkdir(parents=True, exist_ok=True)
            with self.log_path.open("a", encoding="utf-8") as f:
                f.write(json.dumps(row, ensure_ascii=False, default=str) + "\n")
        except OSError as err:
            log.warning("could not write %s: %s", self.log_path, err)
