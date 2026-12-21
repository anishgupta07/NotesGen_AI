"""Shared pytest fixtures isolating DATA_DIR and settings per test module/function."""

from __future__ import annotations

import os
import sys
from pathlib import Path

# Never trace test fixtures or initialize the user's live database during collection.
import tempfile
_test_root = tempfile.TemporaryDirectory()
os.environ["DATA_DIR"] = _test_root.name
os.environ["ACCOUNT_DATABASE_URL"] = ""
os.environ["DATABASE_URL"] = ""
os.environ["RENDER"] = ""
os.environ["LANGCHAIN_TRACING_V2"] = "false"
os.environ["LANGSMITH_TRACING"] = "false"
os.environ["LANGCHAIN_API_KEY"] = ""
os.environ["LANGSMITH_API_KEY"] = ""

import pytest

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))


@pytest.fixture()
def isolated_env(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    monkeypatch.setenv("JWT_SECRET", "test_jwt_secret_for_notesgen_v2_suite_12345")
    monkeypatch.setenv("ALLOW_PAID_USAGE", "false")
    monkeypatch.setenv("DAILY_GENERATION_LIMIT", "2")
    monkeypatch.setenv("DAILY_CHAT_LIMIT", "5")
    monkeypatch.setenv("MAX_CONCURRENT_JOBS_PER_USER", "1")
    monkeypatch.setenv("GEMINI_API_KEY", "test_gemini_key_placeholder")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-2.5-flash")
    monkeypatch.setenv("GEMINI_LIGHT_MODEL", "gemini-2.5-flash")
    monkeypatch.setenv("GROQ_API_KEY", "gsk_test_groq_key_placeholder_123456")

    from core.config import reset_settings_cache
    from core.security.auth import auth_rate_limiter
    from core.security.rate_limiter import circuit_breaker
    from core.db import init_db

    reset_settings_cache()
    auth_rate_limiter.reset()
    circuit_breaker.reset()
    init_db()
    yield tmp_path
    reset_settings_cache()
