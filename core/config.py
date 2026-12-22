"""Centralized server-side configuration for NotesGen AI 2.0.

All provider credentials, model policies, rate limits, and storage paths live here.
API keys are strictly server-managed and are never returned to clients or logged.
"""

from __future__ import annotations

import logging
import os
import secrets
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path
from typing import List, Optional

from dotenv import load_dotenv

load_dotenv()


def is_owner_id(user_id: str) -> bool:
    """Only the account configured on the server has owner privileges."""
    owner = os.getenv("NOTES_OWNER_USER_ID", "").strip()
    return bool(owner and user_id == owner)


logger = logging.getLogger("notesgen.config")

# Models verified as free-tier eligible / non-paid-only on Gemini API.
# Paid-only models (e.g., gemini-4-neon, gemini-4-carbon) are blocked when ALLOW_PAID_USAGE=false.
FREE_TIER_GEMINI_MODELS = {
    "gemini-2.5-flash",
    "gemini-3.8-flash",
    "gemini-4-hydrogen",
}

DEFAULT_GEMINI_FALLBACK_POOL = [
    "gemini-2.5-flash",
    "gemini-3.8-flash",
    "gemini-4-hydrogen",
]

PAID_ONLY_GEMINI_MODELS = {
    "gemini-4-neon",
    "gemini-4-carbon",
    "gemini-2.5-pro",
}

DEFAULT_GROQ_MODEL_POOL = [
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
    "qwen/qwen3.8-27b",
]


def _parse_bool(value: Optional[str], default: bool = False) -> bool:
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _parse_int(value: Optional[str], default: int, minimum: int = 0) -> int:
    if value is None or not value.strip():
        return default
    try:
        parsed = int(value.strip())
        return max(minimum, parsed)
    except ValueError:
        return default


def _parse_csv(value: Optional[str], default: List[str]) -> List[str]:
    if not value or not value.strip():
        return list(default)
    items = [item.strip() for item in value.split(",") if item.strip()]
    return items or list(default)


def is_cloud_environment() -> bool:
    """Detect cloud PaaS environments with strict memory constraints."""
    return bool(
        os.getenv("RENDER")
        or os.getenv("RAILWAY_ENVIRONMENT")
        or os.getenv("SPACE_ID")
        or os.getenv("FLY_APP_NAME")
    )


def _data_directory() -> Path:
    root = Path(__file__).resolve().parents[1]
    configured = os.getenv("DATA_DIR", "").strip()
    if not configured and os.getenv("RENDER") and os.path.ismount("/var/data"):
        return Path("/var/data")
    return (root / (configured or "data")).resolve()


def _resolve_jwt_secret() -> str:
    env_secret = (os.getenv("JWT_SECRET") or "").strip()
    if env_secret and env_secret != "change_this_to_a_long_random_secret_in_production":
        if len(env_secret) < 16:
            logger.warning("JWT_SECRET is shorter than 16 characters; configure a strong random secret.")
        return env_secret

    if is_cloud_environment() and not _parse_bool(os.getenv("ALLOW_EPHEMERAL_JWT_SECRET"), False):
        raise RuntimeError(
            "JWT_SECRET environment variable is required in cloud/production deployments."
        )

    # Publish a complete key atomically, including on concurrent first starts.
    import tempfile
    directory = _data_directory()
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / ".session-key"
    if not path.exists():
        with tempfile.NamedTemporaryFile(dir=directory, delete=False) as tmp:
            tmp.write(secrets.token_urlsafe(48).encode("ascii"))
        try:
            if os.name == "nt":
                os.rename(tmp.name, path)  # Windows refuses to replace an existing key.
            else:
                os.link(tmp.name, path)
        except FileExistsError:
            pass
        finally:
            Path(tmp.name).unlink(missing_ok=True)
    secret = path.read_text(encoding="ascii").strip()
    if len(secret) < 32:
        raise RuntimeError("Invalid local session key. Configure JWT_SECRET.")
    return secret


@dataclass(frozen=True)
class Settings:
    app_name: str = "NotesGen AI"
    app_version: str = "2.0.0"

    # Storage
    data_dir: Path = field(default_factory=lambda: Path(__file__).resolve().parent.parent / "data")

    # Security / Auth
    jwt_secret: str = field(default_factory=_resolve_jwt_secret)
    jwt_legacy_secret: Optional[str] = None
    token_expiry_seconds: int = 7 * 24 * 3600
    auth_rate_limit_per_minute: int = 20
    cors_origins: List[str] = field(
        default_factory=lambda: ["http://localhost:5173", "http://localhost:8000", "http://127.0.0.1:5173"]
    )

    # AI Providers (Server-managed only)
    gemini_api_key: Optional[str] = None
    gemini_model: str = "gemini-2.5-flash"
    gemini_light_model: str = "gemini-2.5-flash"
    groq_api_key: Optional[str] = None
    groq_model: str = "openai/gpt-oss-120b"
    groq_light_model: str = "openai/gpt-oss-20b"
    youtube_data_api_key: Optional[str] = None

    # LangSmith Observability
    langchain_api_key: Optional[str] = None
    langchain_tracing_v2: bool = False
    langchain_project: str = "NotesGen-AI"
    langchain_endpoint: str = "https://api.smith.langchain.com"

    # Cost & Quota Policy
    allow_paid_usage: bool = False
    daily_generation_limit: int = 2
    daily_chat_limit: int = 20
    max_video_duration_minutes: int = 60
    max_concurrent_jobs_per_user: int = 1
    max_upload_mb: int = 50
    provider_timeout_seconds: int = 180

    # Prompt / Schema / Cache Versions
    schema_version: int = 2
    prompt_version: str = "2026.12.v3"

    def ensure_directories(self) -> None:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        (self.data_dir / "downloads").mkdir(parents=True, exist_ok=True)
        (self.data_dir / "vector_db").mkdir(parents=True, exist_ok=True)

    def resolve_gemini_model(self, requested_model: Optional[str] = None, light: bool = False) -> str:
        candidate = (requested_model or (self.gemini_light_model if light else self.gemini_model)).strip()
        if not self.allow_paid_usage and candidate in PAID_ONLY_GEMINI_MODELS:
            logger.warning(
                "Requested paid-only Gemini model '%s' while ALLOW_PAID_USAGE=false; routing to '%s'.",
                candidate,
                self.gemini_light_model,
            )
            return self.gemini_light_model if self.gemini_light_model in FREE_TIER_GEMINI_MODELS else "gemini-2.5-flash"
        return candidate

    def get_gemini_model_candidates(self, light: bool = False) -> List[str]:
        primary = self.resolve_gemini_model(light=light)
        candidates = [primary]
        for fb in DEFAULT_GEMINI_FALLBACK_POOL:
            if fb not in candidates and (self.allow_paid_usage or fb in FREE_TIER_GEMINI_MODELS):
                candidates.append(fb)
        return candidates

    def has_gemini(self) -> bool:
        return bool(self.gemini_api_key)

    def has_groq(self) -> bool:
        return bool(self.groq_api_key)

    def has_langsmith(self) -> bool:
        return bool(self.langchain_tracing_v2 and self.langchain_api_key)

    def public_capabilities(self) -> dict:
        """Non-sensitive capabilities metadata safe to expose to authenticated clients."""
        return {
            "app_version": self.app_version,
            "schema_version": self.schema_version,
            "video_understanding_enabled": self.has_gemini(),
            "text_llm_enabled": self.has_groq() or self.has_gemini(),
            "playlist_api_enabled": bool(self.youtube_data_api_key),
            "langsmith_enabled": self.has_langsmith(),
            "allow_paid_usage": self.allow_paid_usage,
            "limits": {
                "daily_generation_limit": self.daily_generation_limit,
                "daily_chat_limit": self.daily_chat_limit,
                "max_video_duration_minutes": self.max_video_duration_minutes,
                "max_concurrent_jobs_per_user": self.max_concurrent_jobs_per_user,
                "max_upload_mb": self.max_upload_mb,
            },
        }


def load_settings_from_env() -> Settings:
    data_dir = _data_directory()

    allow_paid = _parse_bool(os.getenv("ALLOW_PAID_USAGE"), False)
    gemini_model = (os.getenv("GEMINI_MODEL") or "gemini-2.5-flash").strip() or "gemini-2.5-flash"
    gemini_light = (os.getenv("GEMINI_LIGHT_MODEL") or gemini_model).strip() or "gemini-2.5-flash"

    if not allow_paid:
        if gemini_model in PAID_ONLY_GEMINI_MODELS:
            gemini_model = "gemini-2.5-flash"
        if gemini_light in PAID_ONLY_GEMINI_MODELS:
            gemini_light = "gemini-2.5-flash"

    lc_key = (os.getenv("LANGCHAIN_API_KEY") or os.getenv("LANGSMITH_API_KEY") or "").strip() or None
    raw_tracing = os.getenv("LANGCHAIN_TRACING_V2")
    if raw_tracing is None:
        raw_tracing = os.getenv("LANGSMITH_TRACING")
    # If a LangSmith key is configured and tracing flag is unset, default to enabled
    tracing_enabled = _parse_bool(raw_tracing, default=bool(lc_key))

    settings = Settings(
        data_dir=data_dir,
        jwt_secret=_resolve_jwt_secret(),
        jwt_legacy_secret=(os.getenv("JWT_LEGACY_SECRET") or "").strip() or None,
        token_expiry_seconds=_parse_int(os.getenv("TOKEN_EXPIRY_SECONDS"), 7 * 24 * 3600, minimum=300),
        auth_rate_limit_per_minute=_parse_int(os.getenv("AUTH_RATE_LIMIT_PER_MINUTE"), 20, minimum=1),
        cors_origins=_parse_csv(
            os.getenv("CORS_ORIGINS"),
            ["http://localhost:5173", "http://localhost:8000", "http://127.0.0.1:5173"],
        ),
        gemini_api_key=(os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or "").strip() or None,
        gemini_model=gemini_model,
        gemini_light_model=gemini_light,
        groq_api_key=(os.getenv("GROQ_API_KEY") or "").strip() or None,
        groq_model=(os.getenv("GROQ_MODEL") or "openai/gpt-oss-120b").strip() or "openai/gpt-oss-120b",
        groq_light_model=(os.getenv("GROQ_LIGHT_MODEL") or "openai/gpt-oss-20b").strip() or "openai/gpt-oss-20b",
        youtube_data_api_key=(os.getenv("YOUTUBE_DATA_API_KEY") or "").strip() or None,
        langchain_api_key=lc_key,
        langchain_tracing_v2=tracing_enabled,
        langchain_project=(os.getenv("LANGCHAIN_PROJECT") or "NotesGen-AI").strip() or "NotesGen-AI",
        langchain_endpoint=(os.getenv("LANGCHAIN_ENDPOINT") or "https://api.smith.langchain.com").strip(),
        allow_paid_usage=allow_paid,
        daily_generation_limit=_parse_int(os.getenv("DAILY_GENERATION_LIMIT"), 2, minimum=1),
        daily_chat_limit=_parse_int(os.getenv("DAILY_CHAT_LIMIT"), 20, minimum=1),
        max_video_duration_minutes=_parse_int(os.getenv("MAX_VIDEO_DURATION_MINUTES"), 60, minimum=1),
        max_concurrent_jobs_per_user=_parse_int(os.getenv("MAX_CONCURRENT_JOBS_PER_USER"), 1, minimum=1),
        max_upload_mb=_parse_int(os.getenv("MAX_UPLOAD_MB"), 50, minimum=1),
        provider_timeout_seconds=_parse_int(os.getenv("PROVIDER_TIMEOUT_SECONDS"), 180, minimum=15),
    )
    settings.ensure_directories()
    return settings


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return load_settings_from_env()


def reset_settings_cache() -> None:
    """Useful for tests that mutate environment variables."""
    get_settings.cache_clear()
