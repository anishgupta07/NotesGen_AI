"""Multi-layer database cache for public lecture metadata, multimodal evidence, notes, revision, and practice."""

from __future__ import annotations

import hashlib
import json
from contextlib import closing
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

from core.config import get_settings
from core.db import get_db

CACHE_LAYERS = ("metadata", "evidence", "notes", "revision", "practice")


def build_cache_key(
    cache_layer: str,
    video_id: str,
    source_version: Optional[str] = None,
    timeline_start: Optional[str] = None,
    timeline_end: Optional[str] = None,
    language: str = "english",
    note_format: str = "detailed",
    model_configuration: Optional[str] = None,
    prompt_version: Optional[str] = None,
    schema_version: Optional[int] = None,
    subject_hint: Optional[str] = None,
) -> str:
    settings = get_settings()
    parts = {
        "layer": cache_layer,
        "subject_hint": (subject_hint or "").strip(),
        "video_id": video_id,
        # Older metadata, evidence and documents lack verified timeline bounds.
        "source_version": source_version or ("v5" if cache_layer == "notes" else "v3"),
        "timeline_start": (timeline_start or "start").strip(),
        "timeline_end": (timeline_end or "end").strip(),
        "language": language.lower(),
        "note_format": note_format.lower(),
        "model_config": model_configuration or f"{settings.gemini_model}|{settings.groq_model}",
        "prompt_version": prompt_version or settings.prompt_version,
        "schema_version": schema_version or settings.schema_version,
    }
    raw = json.dumps(parts, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def get_cached_payload(cache_key: str) -> Optional[Any]:
    now_iso = datetime.now(timezone.utc).isoformat()
    with closing(get_db()) as conn:
        row = conn.execute(
            "SELECT payload_json, expires_at FROM lecture_cache WHERE cache_key = ?",
            (cache_key,),
        ).fetchone()
    if not row:
        return None
    if row["expires_at"] and row["expires_at"] < now_iso:
        invalidate_cache_key(cache_key)
        return None
    try:
        return json.loads(row["payload_json"])
    except (TypeError, ValueError):
        return None


def set_cached_payload(
    cache_key: str,
    cache_layer: str,
    video_id: str,
    payload: Any,
    ttl_days: int = 14,
    model_configuration: Optional[str] = None,
) -> None:
    if cache_layer not in CACHE_LAYERS:
        raise ValueError(f"Invalid cache layer: {cache_layer}")
    settings = get_settings()
    now = datetime.now(timezone.utc)
    expires = now + timedelta(days=ttl_days)
    with closing(get_db()) as conn, conn:
        conn.execute(
            """
            INSERT INTO lecture_cache (
                cache_key, cache_layer, video_id, payload_json,
                schema_version, prompt_version, model_config, created_at, expires_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(cache_key) DO UPDATE SET
                payload_json = excluded.payload_json,
                schema_version = excluded.schema_version,
                prompt_version = excluded.prompt_version,
                model_config = excluded.model_config,
                created_at = excluded.created_at,
                expires_at = excluded.expires_at
            """,
            (
                cache_key,
                cache_layer,
                video_id,
                json.dumps(payload, ensure_ascii=False),
                settings.schema_version,
                settings.prompt_version,
                model_configuration or f"{settings.gemini_model}|{settings.groq_model}",
                now.isoformat(),
                expires.isoformat(),
            ),
        )


def invalidate_cache_key(cache_key: str) -> None:
    with closing(get_db()) as conn, conn:
        conn.execute("DELETE FROM lecture_cache WHERE cache_key = ?", (cache_key,))


def invalidate_video_cache(video_id: str) -> int:
    with closing(get_db()) as conn, conn:
        cur = conn.execute("DELETE FROM lecture_cache WHERE video_id = ?", (video_id,))
        return cur.rowcount
