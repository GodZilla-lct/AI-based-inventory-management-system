"""Shared fixtures: a small in-memory MongoDB (mongomock) and service tokens.

No real MongoDB or Ollama is needed. The LLM is replaced by FakeLLM in each test.
"""
import time
from datetime import datetime, timedelta, timezone

import jwt
import mongomock
import pytest
from bson import ObjectId

from app.db import ReadOnlyDB
from app.security import AUDIENCE, ISSUER, Scope

SECRET = "test-shared-secret-at-least-32-bytes-long"
NOW = datetime.now(timezone.utc)
ALL_PERMS = ["chat:use", "stock:read", "sale:read", "dashboard:read", "product:read", "product:view_cost", "retailer:read"]
STAFF_PERMS = ["chat:use", "stock:read", "sale:read", "dashboard:read", "product:read"]

IDS = {k: ObjectId() for k in ["WH", "GLB", "GRT", "FH", "LK", "DJ", "R1", "R2"]}
VAR = {k: ObjectId() for k in ["FH-M-NAV", "FH-L-BLK", "LK-M-BLU", "DJ-M-BLK"]}


def seed(db):
    db.locations.insert_many([
        {"_id": IDS["WH"], "name": "Warehouse", "code": "WH", "type": "warehouse", "status": "active"},
        {"_id": IDS["GLB"], "name": "Gulberg shop", "code": "GLB", "type": "shop", "status": "active"},
        {"_id": IDS["GRT"], "name": "Gujrat shop", "code": "GRT", "type": "shop", "status": "active"},
    ])
    db.products.insert_many([
        {"_id": IDS["FH"], "code": "FH-BS", "name": "Fleece Hoodie", "status": "active"},
        {"_id": IDS["LK"], "code": "LK-PR", "name": "Lawn Kurta, Printed", "status": "active"},
        {"_id": IDS["DJ"], "code": "DJ-CL", "name": "Denim Jacket", "status": "active"},
    ])
    v = lambda vid, pid, sku, size, color, price: {"_id": VAR[vid], "productId": IDS[pid], "sku": sku, "size": size,
                                                    "color": color, "sellingPrice": price, "wholesalePrice": price - 100000,
                                                    "costPrice": price // 2, "minStock": 10, "status": "active"}
    db.variants.insert_many([
        v("FH-M-NAV", "FH", "FH-BS-M-NAV", "M", "Navy", 450000), v("FH-L-BLK", "FH", "FH-BS-L-BLK", "L", "Black", 450000),
        v("LK-M-BLU", "LK", "LK-PR-M-BLU", "M", "Blue", 320000), v("DJ-M-BLK", "DJ", "DJ-CL-M-BLK", "M", "Black", 799000),
    ])
    sl = lambda vid, pid, loc, q: {"variantId": VAR[vid], "productId": IDS[pid], "locationId": IDS[loc], "quantity": q, "reserved": 0}
    db.stock_levels.insert_many([
        sl("FH-M-NAV", "FH", "GLB", 2), sl("FH-M-NAV", "FH", "GRT", 40), sl("FH-M-NAV", "FH", "WH", 300),
        sl("FH-L-BLK", "FH", "GLB", 25), sl("LK-M-BLU", "LK", "GRT", 64), sl("DJ-M-BLK", "DJ", "GLB", 12),
    ])
    sale = lambda loc, vid, pid, qty, price, days_ago, retailer=None: {
        "number": f"S-{ObjectId()}", "channel": "retailer" if retailer else "shop", "locationId": IDS[loc],
        "retailerId": IDS[retailer] if retailer else None, "status": "completed",
        "createdAt": NOW - timedelta(days=days_ago), "itemCount": qty, "total": qty * price,
        "lineItems": [{"variantId": VAR[vid], "productId": IDS[pid], "quantity": qty, "lineTotal": qty * price}]}
    db.sales.insert_many([
        sale("GLB", "FH-M-NAV", "FH", 3, 450000, 1), sale("GLB", "FH-L-BLK", "FH", 2, 450000, 3),
        sale("GRT", "FH-M-NAV", "FH", 5, 450000, 2), sale("GRT", "LK-M-BLU", "LK", 4, 320000, 5),
        sale("GLB", "DJ-M-BLK", "DJ", 1, 799000, 20), sale("GLB", "FH-M-NAV", "FH", 9, 450000, 60),
        sale("WH", "DJ-M-BLK", "DJ", 10, 699000, 4, retailer="R1"),
    ])
    db.retailers.insert_many([
        {"_id": IDS["R1"], "name": "Al-Noor Garments", "balance": 2500000, "creditLimit": 10000000, "status": "active"},
        {"_id": IDS["R2"], "name": "City Style", "balance": 900000, "creditLimit": 5000000, "status": "active"},
    ])
    db.users.insert_one({"email": "admin@x", "passwordHash": "secret"})


@pytest.fixture()
def mongo():
    client = mongomock.MongoClient()
    db = client["stocksense"]
    seed(db)
    return client, ReadOnlyDB(db)


def scope(kind: str = "admin") -> Scope:
    if kind == "admin":
        return Scope("u-admin", "admin", "all", perms=frozenset(ALL_PERMS))
    if kind == "glb":
        return Scope("u-glb", "salesperson", "assigned_locations", (str(IDS["GLB"]),), perms=frozenset(STAFF_PERMS))
    if kind == "retailer":
        return Scope("u-ret", "retailer", "own_retailer", retailer_id=str(IDS["R1"]),
                     perms=frozenset(["chat:use", "product:read", "account:own"]))
    raise ValueError(kind)


def token(kind: str = "admin", secret: str = SECRET, ttl: int = 60, **override) -> str:
    s = scope(kind)
    now = int(time.time())
    claims = {"iss": ISSUER, "aud": AUDIENCE, "sub": s.user_id, "role": s.role, "iat": now, "exp": now + ttl,
              "scope": {"data": s.data, "locations": list(s.location_ids), "retailer": s.retailer_id},
              "perms": sorted(s.perms), **override}
    return jwt.encode(claims, secret, algorithm="HS256")
