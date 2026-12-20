"""Maps a question to one query template plus its parameters.

Keyword rules run first. They are deterministic, need no model and cover the common phrasings.
Only when no rule fires does Qwen choose, and then only from the template names in a JSON schema
enum. Product and shop names are always matched against the real catalogue (catalog.py), so
whatever the model writes, the query only ever uses ids that exist.

Follow-ups ("and at Gujrat?") reuse the template and values of the previous answer, which the
backend stores with each assistant message.
"""
import re
from dataclasses import dataclass

from .catalog import Catalog, Entities
from .llm import LLM, LLMError, parse_json
from .templates import TEMPLATES

RULES: list[tuple[str, str]] = [
    ("reorder_suggestions", r"\b(re-?order|restock|replenish|order more|should i order|need to order)\b"),
    ("sales_forecast", r"\b(forecast|predict|prediction|projected|expect(ed)?|will (we )?sell|going to sell|next (week|month|\d+ days)|trend(ing)?|demand)\b"),
    ("low_stock", r"\b(low stock|running (low|out)|out of stock|below (the )?minimum|short of|stock alerts?)\b"),
    ("retailer_balances", r"\b(owe|owes|owing|outstanding|balance|credit|dues?|receivables?)\b"),
    ("top_products", r"\b(best[- ]?sell\w*|top (\d+ )?(products?|sellers?|items?)|most (sold|popular)|selling (the )?most|popular)\b"),
    ("product_info", r"\b(price|prices|cost|how much (is|does|are)|sizes?|colou?rs?|variants?)\b"),
    ("stock_level", r"\b(stock|how many|in hand|available|left|units? (do we have|at|in))\b"),
    ("sales_summary", r"\b(sales|sold|revenue|turnover|earn(ed|ings)?|income|orders?)\b"),
    ("help", r"\b(help|what can you|who are you|hello|hi|salam)\b"),
]
FOLLOW_UP = re.compile(r"^\s*(and|what about|how about|same for|also|or)\b", re.I)


@dataclass
class Intent:
    template: str
    entities: Entities
    picked_by: str  # rule | llm | follow_up | fallback


def rule_template(question: str) -> str | None:
    low = question.lower()
    for name, pattern in RULES:
        if re.search(pattern, low):
            return name
    return None


def _schema(names: list[str]) -> dict:
    return {
        "type": "object",
        "properties": {
            "template": {"type": "string", "enum": names},
            "product": {"type": ["string", "null"]},
            "location": {"type": ["string", "null"]},
            "days": {"type": ["integer", "null"]},
        },
        "required": ["template", "product", "location", "days"],
    }


def llm_pick(llm: LLM, question: str, names: list[str], history: list[dict]) -> dict:
    menu = "\n".join(f"- {n}: {TEMPLATES[n].description}" for n in names)
    recent = "\n".join(f"{h['role']}: {h['text'][:200]}" for h in history[-4:])
    messages = [
        {"role": "system", "content": "You route questions for a clothing inventory system. Choose the one template "
                                      "that answers the question and copy the product and location words from it. "
                                      f"Templates:\n{menu}\nIf none fits, choose help. Reply with JSON only."},
        {"role": "user", "content": (f"Earlier conversation:\n{recent}\n\n" if recent else "") + f"Question: {question}"},
    ]
    out = parse_json(llm.chat(messages, schema=_schema(names)))
    if out.get("template") not in names:
        raise LLMError(f"model chose an unknown template {out.get('template')!r}")
    return out


def _merge(base: Entities, extra: Entities) -> Entities:
    return Entities(**{k: getattr(base, k) if getattr(base, k) is not None else getattr(extra, k)
                       for k in base.__dataclass_fields__})


def pick(question: str, catalog: Catalog, allowed: list[str], history: list[dict], llm: LLM | None) -> Intent:
    ents = catalog.extract(question)
    last = next((h for h in reversed(history) if h.get("role") == "assistant" and h.get("template")), None)

    name = rule_template(question)
    if last and (FOLLOW_UP.match(question) or name is None) and not (name and name != last["template"]):
        prev = last.get("params") or {}
        prev_ents = Entities(product=catalog.match_product(prev.get("product_code")),
                             location=catalog.location_by_code(prev.get("location_code")),
                             size=prev.get("size"), color=prev.get("color"), days=prev.get("days"))
        if last["template"] in allowed and (FOLLOW_UP.match(question) or ents.product or ents.location):
            return Intent(last["template"], _merge(ents, prev_ents), "follow_up")
    if name:
        return Intent(name, ents, "rule")
    if llm is not None:
        try:
            out = llm_pick(llm, question, allowed, history)
            from_llm = Entities(product=catalog.match_product(out.get("product")),
                                location=catalog.match_location(out.get("location")),
                                days=out.get("days") if isinstance(out.get("days"), int) and 0 < out["days"] <= 365 else None)
            return Intent(out["template"], _merge(ents, from_llm), "llm")
        except LLMError:
            pass
    # A bare product name ("fleece hoodie?") most likely asks about its stock.
    if ents.product and "stock_level" in allowed:
        return Intent("stock_level", ents, "fallback")
    return Intent("help", ents, "fallback")
