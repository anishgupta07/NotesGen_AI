"""Aggregate provider-reported usage without retaining user or prompt information."""
import os
from contextlib import closing
from datetime import datetime, timezone

from core.db.connection import get_db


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
    return {"month": month, "providers": providers, "total": sum(r["tokens"] for r in rows)}
