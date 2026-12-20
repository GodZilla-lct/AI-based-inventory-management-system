import pytest
from fastapi.testclient import TestClient

import app.main as main
from app.assistant.llm import FakeLLM
from app.assistant.service import Assistant
from app.config import Settings

from .conftest import SECRET, token


@pytest.fixture()
def client(mongo, monkeypatch, tmp_path):
    monkeypatch.setattr(main, "connect", lambda uri: mongo)
    monkeypatch.setattr(main, "check_readonly", lambda c: {"readonly": None, "user": None, "detail": "mongomock"})
    main.app.state.settings = Settings(shared_secret=SECRET, log_path=str(tmp_path / "log.jsonl"))
    with TestClient(main.app) as c:
        main.app.state.assistant = Assistant(mongo[1], FakeLLM(fail=True), main.state.get("forecaster"))
        yield c
    del main.app.state.settings


def auth(t):
    return {"Authorization": f"Bearer {t}"}


def test_chat_needs_a_valid_service_token(client):
    body = {"message": "sales last 7 days"}
    assert client.post("/chat", json=body).status_code == 401
    assert client.post("/chat", json=body, headers=auth(token(secret="wrong-secret-that-is-also-32-bytes-long"))).status_code == 401
    assert client.post("/chat", json=body, headers=auth(token(ttl=-5))).status_code == 401
    assert client.post("/chat", json=body, headers=auth(token(ttl=3600))).status_code == 401
    assert client.post("/chat", json=body, headers=auth(token(aud="someone-else"))).status_code == 401
    assert client.post("/chat", json=body, headers=auth(token(perms=["stock:read"]))).status_code == 403
    r = client.post("/chat", json=body, headers=auth(token()))
    assert r.status_code == 200, r.text
    assert r.json()["template"] == "sales_summary" and r.json()["data"]["orders"] == 5


def test_predict_needs_token_once_secret_is_set(client):
    assert client.post("/predict", json={"product_code": "FH-BS"}).status_code == 401
    assert client.post("/predict", json={"product_code": "FH-BS"}, headers=auth(token())).status_code == 200


def test_insights_endpoints(client):
    f = client.get("/insights/forecast", params={"product": "FH-BS", "days": 14}, headers=auth(token()))
    assert f.status_code == 200 and f.json()["data"]["days"] == 14
    assert len(client.get("/insights/forecast", headers=auth(token())).json()["data"]["rising"]) > 0
    r = client.get("/insights/reorder", params={"location": "GLB"}, headers=auth(token()))
    assert r.status_code == 200 and r.json()["data"]["shops"] == ["GLB"]
    assert client.get("/insights/reorder", params={"location": "GRT"}, headers=auth(token("glb"))).status_code == 403


def test_health_reports_database_and_llm(client):
    body = client.get("/health").json()
    assert body["database"]["detail"] == "mongomock" and body["llm"]["model"]
