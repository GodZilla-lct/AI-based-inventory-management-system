"""Read-only access to the StockSense MongoDB.

Two layers keep the assistant from changing data:

1. The MongoDB user (scripts/create_readonly_user.js) only has `find` on a fixed list of
   collections. Users, sessions, payments and the audit log are not on it.
2. This wrapper only offers `find` and `aggregate`, only on the same list, refuses pipelines
   with write stages ($out, $merge) and caps every query at 3 seconds.

`check_readonly()` asks MongoDB which actions the connected user has, so /health can show it
and AI_REQUIRE_READONLY_DB=1 can refuse to start with a user that could write.
"""
from typing import Any

from pymongo import MongoClient
from pymongo.database import Database

ALLOWED_COLLECTIONS = frozenset({
    "products", "variants", "categories", "locations", "stock_levels", "sales", "retailers",
})
WRITE_STAGES = frozenset({"$out", "$merge"})
READ_ACTIONS = frozenset({"find", "listCollections", "listIndexes", "collStats", "dbStats", "dbHash",
                          "killCursors", "changeStream", "planCacheRead", "listSearchIndexes"})
MAX_TIME_MS = 3000
MAX_DOCS = 500


class QueryRejected(ValueError):
    pass


class ReadOnlyDB:
    def __init__(self, db: Database):
        self._db = db

    def _coll(self, name: str):
        if name not in ALLOWED_COLLECTIONS:
            raise QueryRejected(f"collection {name} is not readable by the assistant")
        return self._db[name]

    def find(self, collection: str, filter: dict, projection: dict | None = None,
             sort: list | None = None, limit: int = MAX_DOCS) -> list[dict]:
        cur = self._coll(collection).find(filter, projection, max_time_ms=MAX_TIME_MS)
        if sort:
            cur = cur.sort(sort)
        return list(cur.limit(min(limit, MAX_DOCS)))

    def aggregate(self, collection: str, pipeline: list[dict]) -> list[dict]:
        for stage in pipeline:
            bad = WRITE_STAGES & set(stage)
            if bad:
                raise QueryRejected(f"pipeline stage {sorted(bad)[0]} is not allowed")
            if "$lookup" in stage and stage["$lookup"].get("from") not in ALLOWED_COLLECTIONS:
                raise QueryRejected("$lookup into a collection the assistant may not read")
        return list(self._coll(collection).aggregate(pipeline + [{"$limit": MAX_DOCS}], maxTimeMS=MAX_TIME_MS))


def connect(uri: str) -> tuple[MongoClient, ReadOnlyDB]:
    client = MongoClient(uri, serverSelectionTimeoutMS=3000, appname="stocksense-ai")
    return client, ReadOnlyDB(client.get_default_database("stocksense"))


def check_readonly(client: MongoClient) -> dict[str, Any]:
    """Returns {"readonly": True|False|None, "user": ..., "detail": ...}. None means auth is off."""
    status = client.admin.command({"connectionStatus": 1, "showPrivileges": True})["authInfo"]
    users = status.get("authenticatedUsers", [])
    if not users:
        return {"readonly": None, "user": None,
                "detail": "MongoDB auth is off, so the database cannot enforce read-only. Fine for local dev only."}
    actions = {a for p in status.get("authenticatedUserPrivileges", []) for a in p.get("actions", [])}
    writes = sorted(actions - READ_ACTIONS)
    return {"readonly": not writes, "user": users[0].get("user"),
            "detail": f"user can also: {', '.join(writes[:8])}" if writes else "user can only read"}
