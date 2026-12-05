"""Application-level rate limiting, quota enforcement, concurrency guards, and circuit breaking."""

from __future__ import annotations

import random
import threading
import time
from collections import defaultdict
from dataclasses import dataclass
from typing import Callable, Dict, Optional, Tuple, TypeVar

from core.config import get_settings
from core.db import get_daily_usage_count, get_db

T = TypeVar("T")


class QuotaExceededError(RuntimeError):
    """Raised when per-user or global application quota is exceeded."""


class ProviderUnavailableError(RuntimeError):
    """Raised when an upstream AI provider circuit is open or unavailable."""


@dataclass
class CircuitState:
    failure_count: int = 0
    opened_until: float = 0.0
    last_error: Optional[str] = None


class ProviderCircuitBreaker:
    """Bounded failure circuit breaker per provider ('gemini', 'groq')."""

    def __init__(self, failure_threshold: int = 4, cooldown_seconds: int = 60):
        self.failure_threshold = failure_threshold
        self.cooldown_seconds = cooldown_seconds
        self._states: Dict[str, CircuitState] = defaultdict(CircuitState)
        self._lock = threading.Lock()

    def is_open(self, provider: str) -> bool:
        with self._lock:
            state = self._states[provider]
            if state.opened_until > time.time():
                return True
            if state.opened_until > 0:
                state.opened_until = 0.0
                state.failure_count = 0
            return False

    def record_success(self, provider: str) -> None:
        with self._lock:
            self._states[provider] = CircuitState()

    def record_failure(self, provider: str, error_msg: str) -> None:
        with self._lock:
            state = self._states[provider]
            state.failure_count += 1
            state.last_error = error_msg
            if state.failure_count >= self.failure_threshold:
                state.opened_until = time.time() + self.cooldown_seconds

    def status(self) -> Dict[str, Dict[str, object]]:
        now = time.time()
        with self._lock:
            return {
                provider: {
                    "open": st.opened_until > now,
                    "failure_count": st.failure_count,
                    "retry_after_seconds": max(0, int(st.opened_until - now)),
                }
                for provider, st in self._states.items()
            }

    def reset(self) -> None:
        with self._lock:
            self._states.clear()


circuit_breaker = ProviderCircuitBreaker()

_PROVIDER_CALL_TIMESTAMPS: Dict[str, list[float]] = defaultdict(list)
_PROVIDER_RATE_LOCK = threading.Lock()


def check_global_provider_pacing(provider: str, max_rpm: int = 15) -> None:
    """Enforce a conservative global RPM ceiling per provider to protect shared quota."""
    now = time.time()
    cutoff = now - 60.0
    with _PROVIDER_RATE_LOCK:
        stamps = _PROVIDER_CALL_TIMESTAMPS[provider]
        _PROVIDER_CALL_TIMESTAMPS[provider] = [t for t in stamps if t >= cutoff]
        if len(_PROVIDER_CALL_TIMESTAMPS[provider]) >= max_rpm:
            raise QuotaExceededError(
                f"Service is currently busy ({provider} capacity limit reached). Please retry in a few moments."
            )
        _PROVIDER_CALL_TIMESTAMPS[provider].append(now)


def count_active_jobs_for_user(user_id: str) -> int:
    conn = get_db()
    cursor = conn.cursor()
    active_statuses = (
        "QUEUED",
        "VALIDATING",
        "ANALYZING_VIDEO",
        "CHECKING_EDUCATIONAL_CONTENT",
        "IDENTIFYING_CHAPTERS",
        "GENERATING_NOTES",
        "VALIDATING_OUTPUT",
        "BUILDING_RAG_INDEX",
    )
    placeholders = ",".join("?" for _ in active_statuses)
    cursor.execute(
        f"SELECT COUNT(*) AS cnt FROM generation_jobs WHERE user_id = ? AND status IN ({placeholders})",
        (user_id, *active_statuses),
    )
    row = cursor.fetchone()
    conn.close()
    return int(row["cnt"]) if row else 0


def check_user_generation_quota(user_id: str) -> Tuple[bool, Optional[str]]:
    settings = get_settings()
    active_jobs = count_active_jobs_for_user(user_id)
    if active_jobs >= settings.max_concurrent_jobs_per_user:
        return (
            False,
            f"You already have {active_jobs} active generation job in progress. Please wait for it to finish or cancel it first.",
        )

    used_today = get_daily_usage_count(user_id, "generation")
    if used_today >= settings.daily_generation_limit:
        return (
            False,
            f"Daily lecture generation limit ({settings.daily_generation_limit}/day) reached. "
            "Cached lectures remain accessible, and your quota resets tomorrow (UTC).",
        )
    return True, None


def check_user_chat_quota(user_id: str) -> Tuple[bool, Optional[str]]:
    settings = get_settings()
    used_today = get_daily_usage_count(user_id, "chat")
    if used_today >= settings.daily_chat_limit:
        return (
            False,
            f"Daily doubt-tutor chat limit ({settings.daily_chat_limit}/day) reached. "
            "Your quota resets tomorrow (UTC).",
        )
    return True, None


def get_user_quota_summary(user_id: str) -> Dict[str, object]:
    settings = get_settings()
    gen_used = get_daily_usage_count(user_id, "generation")
    chat_used = get_daily_usage_count(user_id, "chat")
    active_jobs = count_active_jobs_for_user(user_id)
    return {
        "daily_generation_used": gen_used,
        "daily_generation_limit": settings.daily_generation_limit,
        "daily_chat_used": chat_used,
        "daily_chat_limit": settings.daily_chat_limit,
        "active_jobs": active_jobs,
        "max_concurrent_jobs": settings.max_concurrent_jobs_per_user,
        "max_video_duration_minutes": settings.max_video_duration_minutes,
        "allow_paid_usage": settings.allow_paid_usage,
    }


def is_transient_provider_error(exc: Exception) -> bool:
    msg = str(exc).lower()
    transient_markers = [
        "429",
        "rate limit",
        "resource_exhausted",
        "quota",
        "timeout",
        "timed out",
        "503",
        "502",
        "500",
        "temporarily unavailable",
        "connection reset",
    ]
    return any(marker in msg for marker in transient_markers)


def retry_with_backoff(
    fn: Callable[[], T],
    provider: str,
    max_attempts: int = 3,
    base_delay: float = 1.0,
) -> T:
    """Execute a provider call with bounded exponential backoff, jitter, and circuit-breaker updates."""
    if circuit_breaker.is_open(provider):
        raise ProviderUnavailableError(
            f"{provider.capitalize()} service is temporarily cooling down after repeated errors. Please retry shortly."
        )

    last_exc: Optional[Exception] = None
    for attempt in range(max_attempts):
        try:
            check_global_provider_pacing(provider)
            result = fn()
            circuit_breaker.record_success(provider)
            return result
        except QuotaExceededError:
            raise
        except Exception as exc:
            last_exc = exc
            if is_transient_provider_error(exc):
                if attempt < max_attempts - 1:
                    delay = base_delay * (2 ** attempt) + random.uniform(0.1, 0.6)
                    time.sleep(min(delay, 12.0))
                    continue
                circuit_breaker.record_failure(provider, str(exc))
            raise

    assert last_exc is not None
    raise last_exc
