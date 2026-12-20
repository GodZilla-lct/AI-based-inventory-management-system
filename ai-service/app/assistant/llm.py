"""Ollama client for Qwen 2.5 3B (4-bit).

Two calls per question:
  1. pick_template: the model returns JSON matching a schema whose `template` field is an enum
     of the template names, so it can only choose one of the fixed read-only queries.
  2. explain: the model writes the answer from the JSON data it is given, and nothing else.

Tests use FakeLLM; Ollama never runs in CI.
"""
import json
import time
from typing import Protocol

import httpx


class LLMError(RuntimeError):
    pass


class LLM(Protocol):
    name: str

    def chat(self, messages: list[dict], schema: dict | None = None) -> str: ...


class OllamaLLM:
    def __init__(self, url: str, model: str, timeout_s: float = 60):
        self.url = url.rstrip("/")
        self.name = model
        self.timeout_s = timeout_s

    def chat(self, messages: list[dict], schema: dict | None = None) -> str:
        body = {"model": self.name, "messages": messages, "stream": False,
                "options": {"temperature": 0, "num_ctx": 4096}, "keep_alive": "30m"}
        if schema:
            body["format"] = schema  # Ollama structured outputs (JSON schema)
        try:
            r = httpx.post(f"{self.url}/api/chat", json=body, timeout=self.timeout_s)
            r.raise_for_status()
            return r.json()["message"]["content"]
        except (httpx.HTTPError, KeyError, ValueError) as err:
            raise LLMError(f"Ollama call failed: {err}") from err

    def available(self) -> dict:
        try:
            tags = httpx.get(f"{self.url}/api/tags", timeout=2).json().get("models", [])
            names = {m["name"] for m in tags}
            return {"reachable": True, "model_pulled": self.name in names or f"{self.name}:latest" in names}
        except (httpx.HTTPError, ValueError):
            return {"reachable": False, "model_pulled": False}


class FakeLLM:
    """Scripted replies for tests: a list of strings, or a function(messages, schema) -> str."""

    def __init__(self, replies=None, fail: bool = False):
        self.name = "fake"
        self.replies = list(replies or [])
        self.fail = fail
        self.calls: list[dict] = []

    def chat(self, messages, schema=None):
        self.calls.append({"messages": messages, "schema": schema})
        if self.fail:
            raise LLMError("fake LLM is down")
        if callable(self.replies):
            return self.replies(messages, schema)
        if not self.replies:
            raise LLMError("fake LLM has no reply left")
        return self.replies.pop(0)


def timed(fn, *args, **kwargs):
    t = time.perf_counter()
    out = fn(*args, **kwargs)
    return out, round((time.perf_counter() - t) * 1000)


def parse_json(text: str) -> dict:
    try:
        out = json.loads(text)
    except json.JSONDecodeError as err:
        raise LLMError(f"model did not return JSON: {text[:120]}") from err
    if not isinstance(out, dict):
        raise LLMError("model returned JSON that is not an object")
    return out
