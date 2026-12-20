"""Hallucination check: every number in the model's answer must come from the data.

Numbers are collected from the data the template returned (and the question itself), in the
forms people write them: 1234.5, 1,234.5, 1234, 1,235, 1.2k is not accepted. If the answer
contains any other number, the backend shows the template's own plain sentence instead and the
turn is logged with grounded = false.
"""
import re
from datetime import date

NUM = re.compile(r"(?<![\w.])[-+]?\d[\d,]*(?:\.\d+)?")


def _numbers_in(value, out: set[float]) -> None:
    if isinstance(value, bool) or value is None:
        return
    if isinstance(value, (int, float)):
        for v in (value, round(value), round(value, 1), abs(value)):
            out.add(round(float(v), 2))
    elif isinstance(value, str):
        for m in NUM.findall(value):
            out.add(round(float(m.replace(",", "")), 2))
    elif isinstance(value, dict):
        for v in value.values():
            _numbers_in(v, out)
    elif isinstance(value, (list, tuple)):
        for v in value:
            _numbers_in(v, out)


def allowed_numbers(data: dict, question: str) -> set[float]:
    out: set[float] = set()
    _numbers_in(data, out)
    _numbers_in(question, out)
    out.update(float(n) for n in range(0, 11))  # "top 5", "2 shops", list numbering
    today = date.today()
    out.update({float(today.year), float(today.year + 1), float(today.year - 1)})
    return out


def ungrounded_numbers(answer: str, data: dict, question: str) -> list[str]:
    allowed = allowed_numbers(data, question)
    bad = []
    for m in NUM.findall(answer):
        v = round(float(m.replace(",", "")), 2)
        if v in allowed or round(v) in allowed:
            continue
        # dates in the answer such as 2026-12-14 are split by the regex; parts are checked above
        bad.append(m)
    return bad
