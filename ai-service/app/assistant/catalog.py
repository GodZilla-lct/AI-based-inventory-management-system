"""Finds products, shops, sizes, colours and time periods in a question.

Everything is matched against the real catalogue in MongoDB, so a name the model or the
user invents never reaches a query: it either matches a product that exists or it is dropped.
"""
import re
import time
from dataclasses import dataclass, field

from ..db import ReadOnlyDB

CACHE_S = 300
STOP = {"the", "a", "an", "of", "in", "at", "for", "and", "set", "kids", "women", "men", "printed"}
LOCATION_ALIASES = {"gulberg": "GLB", "lahore shop": "GLB", "gujrat": "GRT", "warehouse": "WH", "godown": "WH"}
NUMBER_WORDS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "ten": 10, "twelve": 12}


@dataclass
class Entities:
    product: dict | None = None      # {"_id", "code", "name"}
    location: dict | None = None     # {"_id", "code", "name", "type"}
    size: str | None = None
    color: str | None = None
    days: int | None = None
    unknown_product: str | None = None


def _stem(word: str) -> str:
    word = word.lower()
    for suf in ("ies", "es", "s"):
        if word.endswith(suf) and len(word) > len(suf) + 2:
            return word[: -len(suf)] + ("y" if suf == "ies" else "")
    return word


def _words(text: str) -> list[str]:
    return [_stem(w) for w in re.findall(r"[a-zA-Z]+", text)]


@dataclass
class Catalog:
    products: list[dict] = field(default_factory=list)
    locations: list[dict] = field(default_factory=list)
    sizes: list[str] = field(default_factory=list)
    colors: list[str] = field(default_factory=list)
    loaded_at: float = 0.0

    @classmethod
    def load(cls, db: ReadOnlyDB) -> "Catalog":
        products = db.find("products", {"status": {"$ne": "archived"}}, {"code": 1, "name": 1, "status": 1})
        locations = db.find("locations", {"status": {"$ne": "inactive"}}, {"code": 1, "name": 1, "type": 1})
        sizes = {r["_id"] for r in db.aggregate("variants", [{"$group": {"_id": "$size"}}]) if r["_id"]}
        colors = {r["_id"] for r in db.aggregate("variants", [{"$group": {"_id": "$color"}}]) if r["_id"]}
        return cls(products, locations, sorted(sizes, key=len, reverse=True),
                   sorted(colors, key=len, reverse=True), time.monotonic())

    def stale(self) -> bool:
        return time.monotonic() - self.loaded_at > CACHE_S

    def location_by_code(self, code: str | None) -> dict | None:
        return next((l for l in self.locations if l["code"] == (code or "").upper()), None)

    # --- matching -----------------------------------------------------------------
    def match_product(self, text: str | None) -> dict | None:
        if not text:
            return None
        upper = text.upper()
        for p in self.products:
            if re.search(rf"\b{re.escape(p['code'])}\b", upper):
                return p
        q = set(_words(text))
        best, best_score = None, 0.0
        for p in self.products:
            name = [w for w in _words(p["name"]) if w not in STOP] or _words(p["name"])
            hits = sum(1 for w in name if w in q)
            if not hits:
                continue
            # all name words matched beats a partial match; then prefer the more specific product
            score = hits / len(name) + 0.01 * hits
            gender_words = {"kid": "kids", "women": "women", "woman": "women", "ladie": "women", "men": "men"}
            for w, g in gender_words.items():
                if w in q and g.lower() in p["name"].lower():
                    score += 0.2
            if score > best_score:
                best, best_score = p, score
        return best if best_score >= 0.5 else None

    def match_location(self, text: str | None) -> dict | None:
        if not text:
            return None
        low = text.lower()
        for alias, code in LOCATION_ALIASES.items():
            if alias in low:
                return self.location_by_code(code)
        for l in self.locations:
            if re.search(rf"\b{re.escape(l['code'].lower())}\b", low) or l["name"].lower() in low:
                return l
        return None

    def match_size(self, text: str) -> str | None:
        for s in self.sizes:
            if s == "One":
                pattern = r"\bone\s+size\b"
            elif s.isdigit() or len(s) == 1:
                # "M", "L" and "32" are only sizes when the question says so: "in M", "size 32"
                pattern = rf"\b(?:size|in|waist)\s+{re.escape(s)}\b"
            else:
                pattern = rf"\b{re.escape(s)}\b"
            if re.search(pattern, text, re.I):
                return s
        return None

    def match_color(self, text: str) -> str | None:
        low = text.lower()
        for c in self.colors:
            if re.search(rf"\b{re.escape(c.lower())}\b", low):
                return c
        return None

    def extract(self, text: str) -> Entities:
        e = Entities(product=self.match_product(text), location=self.match_location(text),
                     size=self.match_size(text), color=self.match_color(text), days=parse_days(text))
        return e


def parse_days(text: str) -> int | None:
    low = text.lower()
    m = re.search(r"\b(\d+|" + "|".join(NUMBER_WORDS) + r")\s*(day|week|month)s?\b", low)
    if m:
        n = int(m.group(1)) if m.group(1).isdigit() else NUMBER_WORDS[m.group(1)]
        return max(1, min(n * {"day": 1, "week": 7, "month": 30}[m.group(2)], 365))
    for phrase, days in (("today", 1), ("yesterday", 2), ("week", 7), ("fortnight", 14), ("month", 30),
                         ("quarter", 90), ("year", 365)):
        if re.search(rf"\b{phrase}\b", low):
            return days
    return None
