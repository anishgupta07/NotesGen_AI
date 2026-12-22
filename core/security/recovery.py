"""Short-lived, single-use password reset links for the unified account store."""

import hashlib
import logging
import os
import re
import secrets
import time
import unicodedata
from contextlib import closing

import requests

from core.db import get_db
from core.security import accounts
from core.security.auth import hash_password

TTL = 15 * 60
COOLDOWN = 60
logger = logging.getLogger(__name__)


def strong_password(password: str) -> bool:
    return (
        12 <= len(password) <= 256
        and any(c.isupper() for c in password)
        and any(c.islower() for c in password)
        and any(c.isdecimal() for c in password)
        and any(unicodedata.category(c)[0] in "PS" for c in password)
    )


def valid_email(email: str) -> bool:
    return bool(re.fullmatch(r"[a-z0-9.!#$%&'*+/=?^_{}|~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+", email))


def app_url() -> str:
    origin = os.getenv("PUBLIC_APP_URL", "").strip() or os.getenv("RENDER_EXTERNAL_URL", "").strip()
    return origin.rstrip("/")


def configuration_errors() -> list[str]:
    """Report setup problems without including email addresses or secret values."""
    errors = []
    if accounts.enabled():
        errors.append("Switch from ACCOUNT_DATABASE_URL to DATABASE_URL")
    if not os.getenv("RESEND_API_KEY", "").strip():
        errors.append("Set RESEND_API_KEY")
    if not os.getenv("RESET_EMAIL_FROM", "").strip():
        errors.append("Set RESET_EMAIL_FROM")
    if not re.fullmatch(r"https://[a-zA-Z0-9.-]+(?::\d+)?", app_url()):
        errors.append("Set PUBLIC_APP_URL to an HTTPS origin without a path")
    return errors


def configured() -> bool:
    return not configuration_errors()


def digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def send_link(email: str) -> None:
    if not valid_email(email):
        return
    token = secrets.token_urlsafe(32)
    expires = int(time.time()) + TTL
    with closing(get_db()) as conn, conn:
        sent = conn.execute("""
            INSERT INTO password_resets (user_id, digest, expires_at)
            SELECT id, ?, ? FROM users WHERE email = ?
            ON CONFLICT(user_id) DO UPDATE SET digest=excluded.digest, expires_at=excluded.expires_at
            WHERE password_resets.expires_at <= ?
        """, (digest(token), expires, email, expires - COOLDOWN))
        if not sent.rowcount:
            return

    link = f"{app_url()}/reset-password#token={token}"
    try:
        response = requests.post(
            "https://api.resend.com/emails",
            headers={"Authorization": "Bearer " + os.environ["RESEND_API_KEY"].strip()},
            json={
                "from": os.environ["RESET_EMAIL_FROM"].strip(), "to": [email],
                "subject": "Reset your NotesGen AI password",
                "text": f"Choose a new password within 15 minutes:\n\n{link}\n\n"
                        "If you didn't request this, you can ignore this email.",
            },
            timeout=10, allow_redirects=False,
        )
        if 200 <= response.status_code < 300:
            return
    except requests.RequestException:
        pass
    logger.warning("Password reset delivery failed. Check the email provider.")
    with closing(get_db()) as conn, conn:
        conn.execute("DELETE FROM password_resets WHERE digest = ?", (digest(token),))


def consume(token: str, password: str) -> bool:
    if not re.fullmatch(r"[\w-]{43}", token, re.ASCII):
        return False
    with closing(get_db()) as conn, conn:
        row = conn.execute("""
            DELETE FROM password_resets WHERE digest = ? AND expires_at > ? RETURNING user_id
        """, (digest(token), int(time.time()))).fetchone()
        if not row:
            return False
        conn.execute("""
            UPDATE users SET password_hash = ?, auth_version = auth_version + 1 WHERE id = ?
        """, (hash_password(password), row["user_id"]))
    return True
