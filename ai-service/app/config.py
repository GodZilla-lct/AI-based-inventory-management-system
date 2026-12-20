"""Settings, all from environment variables (see .env.example)."""
import os
from dataclasses import dataclass, field

try:  # read ai-service/.env when python-dotenv is installed
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass


def _bool(name: str, default: bool = False) -> bool:
    return os.environ.get(name, str(default)).strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class Settings:
    # MongoDB, connected as the read-only user created by scripts/create_readonly_user.js
    mongo_uri: str = field(default_factory=lambda: os.environ.get(
        "AI_MONGO_URI", "mongodb://localhost:27017/stocksense?replicaSet=rs0"))
    # Refuse to start unless the MongoDB user can only read. Turn on in any shared or production setup.
    require_readonly_db: bool = field(default_factory=lambda: _bool("AI_REQUIRE_READONLY_DB"))
    # Shared with the Node backend (AI_SHARED_SECRET there). Node signs a short-lived service token with it.
    shared_secret: str = field(default_factory=lambda: os.environ.get("AI_SHARED_SECRET", ""))
    ollama_url: str = field(default_factory=lambda: os.environ.get("OLLAMA_URL", "http://localhost:11434"))
    ollama_model: str = field(default_factory=lambda: os.environ.get("OLLAMA_MODEL", "qwen2.5:3b-instruct-q4_K_M"))
    ollama_timeout_s: float = field(default_factory=lambda: float(os.environ.get("OLLAMA_TIMEOUT_S", "60")))
    # JSON Lines log of every question, query, result and answer (one line per chat turn).
    log_path: str = field(default_factory=lambda: os.environ.get("AI_LOG_PATH", "logs/assistant.jsonl"))


settings = Settings()
