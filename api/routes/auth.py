"""Authentication, user preferences, health check, and quota routes."""

from __future__ import annotations

from typing import Any, Dict

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response

from api.dependencies import enforce_auth_rate_limit, get_current_user, is_owner, public_user_payload
from api.schemas import (
    ForgotPasswordRequest, LoginRequest, RegisterRequest, ResetPasswordRequest, UpdatePreferencesRequest,
)
from core.ai.provider_router import get_langsmith_status
from core.config import get_settings
from core.db import postgres_enabled, update_user_preferences
from core.security import accounts, recovery
from core.security.auth import create_access_token
from core.security.rate_limiter import get_user_quota_summary

router = APIRouter(tags=["auth"])


def require_strong_password(password: str):
    if not recovery.strong_password(password):
        raise HTTPException(400, "Use 8–256 characters with uppercase and lowercase letters, a digit and a symbol.")


@router.post("/api/auth/forgot-password")
def forgot_password(req: ForgotPasswordRequest, request: Request, tasks: BackgroundTasks):
    enforce_auth_rate_limit(request, "forgot")
    if not recovery.configured():
        raise HTTPException(503, "Password recovery is unavailable. Please contact support.")
    tasks.add_task(recovery.send_link, req.email.strip().lower())
    return {"message": "If an account exists, a reset link will arrive by email."}


@router.post("/api/auth/reset-password")
def reset_password(req: ResetPasswordRequest, request: Request):
    enforce_auth_rate_limit(request, "reset")
    require_strong_password(req.password)
    if accounts.enabled() or not recovery.consume(req.token, req.password):
        raise HTTPException(400, "This link is invalid or expired. Request a new link.")
    return {"message": "Password updated. Log in with your new password."}


@router.post("/api/auth/register")
def register(req: RegisterRequest, request: Request):
    enforce_auth_rate_limit(request, "register")
    email_clean = req.email.strip().lower()
    require_strong_password(req.password)
    if not recovery.valid_email(email_clean):
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")
    try:
        user = accounts.register(req.name, email_clean, req.password)
    except accounts.ExistingAccount:
        raise HTTPException(status_code=409, detail="An account with this email already exists. Please log in.")
    token = create_access_token(user_id=user["id"], email=user["email"], name=user["name"],
                                auth_version=user.get("auth_version", 0))
    return {"token": token, "user": public_user_payload(user)}


@router.post("/api/auth/login")
def login(req: LoginRequest, request: Request):
    enforce_auth_rate_limit(request, "login")
    email_clean = req.email.strip().lower()
    user = accounts.login(email_clean, req.password)
    if not user:
        raise HTTPException(status_code=401, detail="Incorrect email or password. Please try again.")
    token = create_access_token(user_id=user["id"], email=user["email"], name=user["name"],
                                auth_version=user.get("auth_version", 0))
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


@router.head("/api/health", include_in_schema=False)
def health_check_head():
    return Response(status_code=200)


@router.get("/api/health")
def health_check():
    s = get_settings()
    return {
        "status": "ok",
        "app": s.app_name,
        "storage": "postgresql" if postgres_enabled() else "sqlite",
        "password_recovery_configured": recovery.configured(),
        "version": s.app_version,
        "capabilities": s.public_capabilities(),
    }


@router.get("/api/owner/usage")
def owner_usage(current_user: Dict[str, Any] = Depends(get_current_user)):
    if not is_owner(current_user):
        raise HTTPException(403, "Owner access required.")
    from core.db.llm_usage import report
    return report()


@router.get("/api/quota")
def get_quota(current_user: Dict[str, Any] = Depends(get_current_user)):
    return get_user_quota_summary(current_user["id"])
