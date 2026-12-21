"""Authentication, user preferences, health check, and quota routes."""

from __future__ import annotations

from typing import Any, Dict

from fastapi import APIRouter, Depends, HTTPException, Request

from api.dependencies import enforce_auth_rate_limit, get_current_user, public_user_payload
from api.schemas import LoginRequest, RegisterRequest, UpdatePreferencesRequest
from core.ai.provider_router import get_langsmith_status
from core.config import get_settings
from core.db import postgres_enabled, update_user_preferences
from core.security import accounts
from core.security.auth import create_access_token
from core.security.rate_limiter import get_user_quota_summary

router = APIRouter(tags=["auth"])


@router.post("/api/auth/register")
def register(req: RegisterRequest, request: Request):
    enforce_auth_rate_limit(request, "register")
    email_clean = req.email.strip().lower()
    if "@" not in email_clean or "." not in email_clean.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")
    try:
        user = accounts.register(req.name, email_clean, req.password)
    except accounts.ExistingAccount:
        raise HTTPException(status_code=409, detail="An account with this email already exists. Please log in.")
    token = create_access_token(user_id=user["id"], email=user["email"], name=user["name"])
    return {"token": token, "user": public_user_payload(user)}


@router.post("/api/auth/login")
def login(req: LoginRequest, request: Request):
    enforce_auth_rate_limit(request, "login")
    email_clean = req.email.strip().lower()
    user = accounts.login(email_clean, req.password)
    if not user:
        raise HTTPException(status_code=401, detail="Incorrect email or password. Please try again.")
    token = create_access_token(user_id=user["id"], email=user["email"], name=user["name"])
    return {"token": token, "user": public_user_payload(user)}


@router.get("/api/auth/me")
def get_current_user_profile(current_user: Dict[str, Any] = Depends(get_current_user)):
    s = get_settings()
    return {
        **public_user_payload(current_user),
        "capabilities": s.public_capabilities(),
        "quota": get_user_quota_summary(current_user["id"]),
        "langsmith_status": get_langsmith_status(),
    }


@router.put("/api/auth/preferences")
def update_preferences(
    req: UpdatePreferencesRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    updated = update_user_preferences(
        current_user["id"],
        theme_preference=req.theme_preference,
        notes_font_preference=req.notes_font_preference,
    )
    return public_user_payload(updated)


@router.get("/api/health")
def health_check():
    s = get_settings()
    return {
        "status": "ok",
        "app": s.app_name,
        "storage": "postgresql" if postgres_enabled() else "sqlite",
        "version": s.app_version,
        "capabilities": s.public_capabilities(),
    }


@router.get("/api/quota")
def get_quota(current_user: Dict[str, Any] = Depends(get_current_user)):
    return get_user_quota_summary(current_user["id"])
