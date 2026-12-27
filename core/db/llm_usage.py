"""Aggregate provider-reported usage without retaining user or prompt information."""
import os
from contextlib import closing
from datetime import datetime, timezone

from core.db.connection import get_db


def day_key():
    return datetime.now(timezone.utc).date().isoformat()


def record_video(seconds: int):
    """Add one direct Gemini response, including calls that need a text-only repair."""
    if seconds <= 0:
        return
    with closing(get_db()) as conn, conn:
        conn.execute("""
            INSERT INTO gemini_video_usage (day_key, seconds_used, calls)
            VALUES (?, ?, 1)
            ON CONFLICT(day_key) DO UPDATE SET
                seconds_used = gemini_video_usage.seconds_used + excluded.seconds_used,
                calls = gemini_video_usage.calls + 1
        """, (day_key(), seconds))


def _video_report(conn):
    day = day_key()
    row = conn.execute("SELECT seconds_used, calls FROM gemini_video_usage WHERE day_key = ?", (day,)).fetchone()
    used = row["seconds_used"] if row else 0
    raw = os.getenv("GEMINI_DAILY_VIDEO_MINUTES", "").strip()
    minutes = int(raw) if raw.isascii() and raw.isdigit() and len(raw) <= 9 else 0
    budget = (minutes or 480) * 60
    return {"day": day, "calls": row["calls"] if row else 0, "used_seconds": used,
            "budget_seconds": budget, "remaining_seconds": max(0, budget - used)}


def month_key():
    return datetime.now(timezone.utc).strftime("%Y-%m")


def record(provider, model, task, total, inputs, outputs):
    if task.startswith("Chapter "):
        task = "Outline" if "Outline" in task else "Explanation"
    with closing(get_db()) as conn, conn:
        conn.execute("""
            INSERT INTO model_usage (month_key, provider, model, task, calls, tokens, input_tokens, output_tokens)
            VALUES (?, ?, ?, ?, 1, ?, ?, ?)
            ON CONFLICT(month_key, provider, model, task) DO UPDATE SET
                calls = model_usage.calls + 1, tokens = model_usage.tokens + excluded.tokens,
                input_tokens = model_usage.input_tokens + excluded.input_tokens,
                output_tokens = model_usage.output_tokens + excluded.output_tokens
        """, (month_key(), provider, model, task, total, inputs, outputs))


def report():
    month = month_key()
    with closing(get_db()) as conn:
        video = _video_report(conn)
        rows = [dict(r) for r in conn.execute(
            "SELECT * FROM model_usage WHERE month_key = ? ORDER BY tokens DESC", (month,)
        ).fetchall()]
    providers = []
    for name in ("Gemini", "Groq", "Other"):
        group = [r for r in rows if r["provider"] == name]
        if name == "Other" and not group:
            continue
        used = sum(r["tokens"] for r in group)
        raw = os.getenv(f"{name.upper()}_MONTHLY_TOKEN_BUDGET", "").strip()
        budget = int(raw) if raw.isascii() and raw.isdigit() and len(raw) <= 15 else None
        providers.append(dict(provider=name, used=used, budget=budget,
                              remaining=max(0, budget - used) if budget is not None else None,
                              breakdown=group))
    return {"month": month, "providers": providers, "total": sum(r["tokens"] for r in rows),
            "gemini_video": video}
