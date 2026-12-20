from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def test_health(client):
    body = client.get("/health").json()
    assert body["status"] == "ok" and body["model_loaded"]


def test_predict_defaults(client):
    r = client.post("/predict", json={"product_code": "FH-BS"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert len(body["daily"]) == 28
    assert body["start_date"] == str(date.fromisoformat(client.get("/health").json()["history_end"]) + timedelta(days=1))
    assert body["product"]["name"] == "Fleece Hoodie"
    assert body["total_units"] > 0 and body["trend"] in {"up", "down", "flat"}
    assert all(d["units"] >= 0 for d in body["daily"])


def test_all_is_sum_of_shops(client):
    req = {"product_code": "LK-PR", "days": 14}
    total = client.post("/predict", json=req).json()["total_units"]
    shops = sum(client.post("/predict", json={**req, "location": loc}).json()["total_units"] for loc in ("GLB", "GRT"))
    assert abs(total - shops) < 1


def test_winter_product_peaks_in_winter(client):
    end = date.fromisoformat(client.get("/health").json()["history_end"])
    def total(code, start):
        return client.post("/predict", json={"product_code": code, "start_date": str(start), "days": 28}).json()["total_units"]
    jan, jul = date(end.year + 1, 1, 5), date(end.year + 1, 7, 6)
    assert total("FH-BS", jan) > total("FH-BS", jul)
    assert total("LK-PR", jul) > total("LK-PR", jan)


def test_custom_history(client):
    start = date(2025, 1, 1)
    history = [{"date": str(start + timedelta(days=i)), "units": 10 + (i % 7)} for i in range(730)]
    r = client.post("/predict", json={"product_code": "CP-PK", "location": "GLB", "history": history, "days": 7})
    assert r.status_code == 200, r.text
    assert r.json()["start_date"] == str(start + timedelta(days=730))


@pytest.mark.parametrize("payload", [
    {"product_code": "NOPE"},
    {"product_code": "FH-BS", "days": 400},
    {"product_code": "FH-BS", "start_date": "2020-01-01"},
    {"product_code": "FH-BS", "history": [{"date": "2026-01-01", "units": 1}]},
])
def test_bad_requests(client, payload):
    assert client.post("/predict", json=payload).status_code == 422
