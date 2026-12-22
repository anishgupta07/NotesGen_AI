"""Application-level rate limiting, quota enforcement, concurrency guards, and circuit breaking."""

from __future__ import annotations

import random
import threading
import time
from collections import defaultdict
from contextlib import closing
from dataclasses import dataclass
from typing import Callable, Dict, Optional, Tuple, TypeVar

from core.config import get_settings, is_owner_id
from core.db import get_daily_usage_count, get_db
from core.jobs import ACTIVE_JOB_STATUSES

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
        stamps = [t for t in _PROVIDER_CALL_TIMESTAMPS[provider] if t >= cutoff]
        if len(stamps) >= max_rpm:
            _PROVIDER_CALL_TIMESTAMPS[provider] = stamps
            raise QuotaExceededError(
                f"Service is currently busy ({provider} capacity limit reached). Please retry in a few moments."
            )
        stamps.append(now)
        _PROVIDER_CALL_TIMESTAMPS[provider] = stamps


def count_active_jobs_for_user(user_id: str) -> int:
    placeholders = ",".join("?" for _ in ACTIVE_JOB_STATUSES)
    with closing(get_db()) as conn:
        row = conn.execute(
            f"SELECT COUNT(*) AS cnt FROM generation_jobs WHERE user_id = ? AND status IN ({placeholders})",
            (user_id, *ACTIVE_JOB_STATUSES),
        ).fetchone()
    return int(row["cnt"]) if row else 0


def check_user_generation_quota(user_id: str) -> Tuple[bool, Optional[str]]:
    settings = get_settings()
    active_jobs = count_active_jobs_for_user(user_id)
    if active_jobs >= settings.max_concurrent_jobs_per_user:
        return (
            False,
            f"You already have {active_jobs} active generation job in progress. Please wait for it to finish or cancel it first.",
        )

    if is_owner_id(user_id):
        return True, None
    used_today = get_daily_usage_count(user_id, "generation")
    if used_today >= settings.daily_generation_limit:
        return (
            False,
            f"Daily lecture generation limit ({settings.daily_generation_limit}/day) reached. "
            "Cached lectures remain accessible, and your quota resets tomorrow (UTC).",
        )
    return True, None


def get_user_quota_summary(user_id: str) -> Dict[str, object]:
    settings = get_settings()
    unlimited = is_owner_id(user_id)
    with closing(get_db()) as conn:
        waiting = conn.execute(
            "SELECT COUNT(*) AS n FROM generation_jobs WHERE user_id=? AND status='WAITING'", (user_id,)
        ).fetchone()["n"]
    gen_used = get_daily_usage_count(user_id, "generation")
    chat_used = get_daily_usage_count(user_id, "chat")
    active_jobs = count_active_jobs_for_user(user_id)
    return {
        "daily_generation_used": gen_used,
        "daily_generation_limit": None if unlimited else settings.daily_generation_limit,
        "waiting_jobs": waiting,
        "daily_chat_used": chat_used,
        "daily_chat_limit": None if unlimited else settings.daily_chat_limit,
        "active_jobs": active_jobs,
        "max_concurrent_jobs": settings.max_concurrent_jobs_per_user,
        "max_video_duration_minutes": settings.max_video_duration_minutes,
        "allow_paid_usage": settings.allow_paid_usage,
    }


def is_transient_provider_error(exc: Exception) -> bool:
    msg = str(exc).lower()
    transient_markers = (
        "429",
        "rate limit",
        "resource_exhausted",
        "timeout",
        "timed out",
        "503",
        "502",
        "500",
        "temporarily unavailable",
        "connection reset",
    )
    return any(marker in msg for marker in transient_markers)


def retry_with_backoff(
    fn: Callable[[], T],
    provider: str,
    max_attempts: int = 3,
    base_delay: float = 1.0,
) -> T:
    """Execute a provider call with pacing, bounded exponential backoff, jitter, and circuit breaking."""
    if circuit_breaker.is_open(provider):
        raise ProviderUnavailableError(
            f"{provider.capitalize()} service is temporarily cooling down after repeated errors. Please retry shortly."
        )

    # Count one logical provider call against global RPM pacing, not every retry attempt.
    check_global_provider_pacing(provider)
    last_exc: Optional[Exception] = None
    for attempt in range(max_attempts):
        try:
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
