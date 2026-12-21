"""Authentication, password hashing, JWT tokens, and auth rate limiting."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import threading
import time
from collections import defaultdict, deque
from typing import Any, Deque, Dict, Optional

import bcrypt

from core.config import get_settings


def _prepare_bcrypt_bytes(password: str) -> bytes:
    """Bcrypt truncates inputs beyond 72 bytes; pre-hash long passwords safely."""
    raw = password.encode("utf-8")
    if len(raw) <= 72:
        return raw
    return hashlib.sha256(raw).hexdigest().encode("ascii")


def hash_password(password: str) -> str:
    """Hash password using bcrypt (cost factor 12), pre-hashing inputs beyond 72 bytes."""
    prepared = _prepare_bcrypt_bytes(password)
    hashed = bcrypt.hashpw(prepared, bcrypt.gensalt(rounds=12)).decode("utf-8")
    return f"bcrypt_sha256${hashed}" if len(password.encode("utf-8")) > 72 else hashed


def _verify_legacy_pbkdf2(password: str, hashed_password: str) -> bool:
    try:
        parts = hashed_password.split("$")
        if len(parts) != 3:
            return False
        meta, salt, stored_hash = parts
        iterations = int(meta.split(":")[-1])
        derived = hashlib.pbkdf2_hmac(
            "sha256",
            password.encode("utf-8"),
            salt.encode("utf-8"),
            iterations,
        )
        return hmac.compare_digest(derived.hex(), stored_hash)
    except Exception:
        return False


def verify_password(password: str, hashed_password: str) -> bool:
    """Verify password against bcrypt or legacy PBKDF2-HMAC-SHA256 hash."""
    if not hashed_password:
        return False
    try:
        if hashed_password.startswith("pbkdf2:sha256:"):
            return _verify_legacy_pbkdf2(password, hashed_password)
        if hashed_password.startswith("bcrypt_sha256$"):
            stored = hashed_password[len("bcrypt_sha256$"):].encode("utf-8")
            digest = hashlib.sha256(password.encode("utf-8")).hexdigest().encode("ascii")
            return bcrypt.checkpw(digest, stored)
        if hashed_password.startswith("$2"):
            return bcrypt.checkpw(_prepare_bcrypt_bytes(password), hashed_password.encode("utf-8"))
        return False
    except Exception:
        return False


def needs_password_rehash(hashed_password: str) -> bool:
    """Return True for legacy PBKDF2 hashes so login can transparently upgrade to bcrypt."""
    return bool(hashed_password and hashed_password.startswith("pbkdf2:sha256:"))


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("utf-8")


def _b64url_decode(s: str) -> bytes:
    padding = "=" * (4 - (len(s) % 4)) if (len(s) % 4) != 0 else ""
    return base64.urlsafe_b64decode(s + padding)


def create_access_token(user_id: str, email: str, name: str, auth_version: int = 0) -> str:
    """Generate a signed HS256 JWT token using server-managed JWT_SECRET."""
    settings = get_settings()
    now = int(time.time())
    header = {"alg": "HS256", "typ": "JWT"}
    payload = {
        "sub": user_id,
        "user_id": user_id,
        "email": email,
        "name": name,
        "auth_version": auth_version,
        "iat": now,
        "exp": now + settings.token_expiry_seconds,
    }

    header_b64 = _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    payload_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    message = f"{header_b64}.{payload_b64}"

    signature = hmac.new(
        settings.jwt_secret.encode("utf-8"),
        message.encode("utf-8"),
        hashlib.sha256,
    ).digest()
    return f"{message}.{_b64url_encode(signature)}"


def decode_access_token(token: str) -> Optional[Dict[str, Any]]:
    """Verify HS256 signature and expiration; returns payload or None."""
    settings = get_settings()
    try:
        parts = token.strip().split(".")
        if len(parts) != 3:
            return None
        header_b64, payload_b64, signature_b64 = parts
        header = json.loads(_b64url_decode(header_b64).decode("utf-8"))
        if header.get("alg") != "HS256":
            return None

        message = f"{header_b64}.{payload_b64}"
        actual_sig = _b64url_decode(signature_b64)

        secrets_to_try = [settings.jwt_secret]
        if settings.jwt_legacy_secret:
            secrets_to_try.append(settings.jwt_legacy_secret)

        valid_sig = any(
            hmac.compare_digest(
                hmac.new(sec.encode("utf-8"), message.encode("utf-8"), hashlib.sha256).digest(),
                actual_sig,
            )
            for sec in secrets_to_try
        )
        if not valid_sig:
            return None

        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
        if payload.get("exp", 0) < time.time():
            return None
        if not payload.get("user_id") and payload.get("sub"):
            payload["user_id"] = payload["sub"]
        return payload
    except Exception:
        return None


class SlidingWindowRateLimiter:
    """Thread-safe in-memory sliding-window rate limiter for auth endpoints."""

    def __init__(self, window_seconds: int = 60):
        self.window_seconds = window_seconds
        self._hits: Dict[str, Deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def allow(self, key: str, limit: int) -> bool:
        now = time.time()
        cutoff = now - self.window_seconds
        with self._lock:
            if len(self._hits) > 500:
                stale = [k for k, v in self._hits.items() if not v or v[-1] < cutoff]
                for k in stale:
                    del self._hits[k]
            q = self._hits[key]
            while q and q[0] < cutoff:
                q.popleft()
            if len(q) >= limit:
                return False
            q.append(now)
            return True

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


auth_rate_limiter = SlidingWindowRateLimiter(window_seconds=60)
