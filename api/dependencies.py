"""Shared FastAPI dependencies for authentication, rate limiting, and user serialization."""

from __future__ import annotations

import os
from typing import Any, Dict, Optional

from fastapi import Header, HTTPException, Request, status

from core.config import get_settings
from core.security import accounts
from core.security.auth import auth_rate_limiter, decode_access_token


def client_rate_key(request: Request, suffix: str) -> str:
    ip = request.client.host if request.client else "unknown"
    return f"{ip}:{suffix}"


def enforce_auth_rate_limit(request: Request, scope: str) -> None:
    limit = get_settings().auth_rate_limit_per_minute
    if not auth_rate_limiter.allow(client_rate_key(request, scope), limit=limit):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many authentication attempts. Please wait a minute and try again.",
        )


def is_owner(user: Dict[str, Any]) -> bool:
    owner = os.getenv("NOTES_OWNER_USER_ID", "").strip()
    return bool(owner and user["id"] == owner)


def public_user_payload(user: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": user["id"],
        "is_owner": is_owner(user),
        "name": user["name"],
        "email": user["email"],
        "theme_preference": user.get("theme_preference") or "light",
        "notes_font_preference": user.get("notes_font_preference") or "standard",
    }


def get_current_user(authorization: Optional[str] = Header(None)) -> Dict[str, Any]:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please sign in.",
        )
    token = authorization.split(" ", 1)[1].strip()
    payload = decode_access_token(token)
    if not payload or "user_id" not in payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired or invalid token. Please sign in again.",
        )
    user = accounts.session_user(payload["user_id"])
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Your account record is missing from this server. Check the deployment storage before creating another account.",
        )
    if payload.get("auth_version", 0) != user.get("auth_version", 0):
        raise HTTPException(status_code=401, detail="Password changed. Please log in again.")
    return user
