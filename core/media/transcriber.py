"""Speech-to-text transcription for uploaded audio/video files using server-managed Groq Whisper."""

from __future__ import annotations

import logging
import os
from functools import lru_cache
from typing import Any, List, Optional, Tuple

from core.config import get_settings
from core.security.rate_limiter import retry_with_backoff

logger = logging.getLogger("notesgen.transcriber")


@lru_cache(maxsize=2)
def _groq_client(api_key: str):
    from groq import Groq

    return Groq(api_key=api_key)


def _extract_text(res: Any) -> str:
    if isinstance(res, str):
        return res
    if isinstance(res, dict):
        return str(res.get("text") or "")
    return str(getattr(res, "text", str(res)))


def _fmt_mmss(total_seconds: float) -> str:
    sec = max(0, int(round(total_seconds)))
    h, rem = divmod(sec, 3600)
    m, s = divmod(rem, 60)
    return f"{h}:{m:02d}:{s:02d}" if h else f"{m:02d}:{s:02d}"


def _seg_field(seg: Any, key: str, default: Any = None) -> Any:
    return seg.get(key, default) if isinstance(seg, dict) else getattr(seg, key, default)


def _group_segments(raw_segments: list, offset_sec: float, target_window_sec: int = 25) -> Tuple[List[str], float]:
    """Merge short Whisper cues into readable timestamped lines for outline detection and Source view."""
    lines: List[str] = []
    bucket_text: List[str] = []
    bucket_start: Optional[float] = None
    bucket_end: float = offset_sec
    last_local_end: float = 0.0

    for seg in raw_segments:
        txt = str(_seg_field(seg, "text", "") or "").strip()
        if not txt:
            continue
        start = float(_seg_field(seg, "start", last_local_end) or 0.0)
        end = float(_seg_field(seg, "end", start) or start)
        last_local_end = max(last_local_end, end)

        if bucket_start is None:
            bucket_start = offset_sec + start
        bucket_text.append(txt)
        bucket_end = offset_sec + max(end, start)

        if bucket_end - bucket_start >= target_window_sec:
            lines.append(f"[{_fmt_mmss(bucket_start)} - {_fmt_mmss(bucket_end)}] {' '.join(bucket_text)}")
            bucket_text = []
            bucket_start = None

    if bucket_text and bucket_start is not None:
        lines.append(f"[{_fmt_mmss(bucket_start)} - {_fmt_mmss(max(bucket_end, bucket_start + 1))}] {' '.join(bucket_text)}")

    return lines, last_local_end


def _call_whisper(chunk_path: str, api_key: str, language: str, response_format: str) -> Any:
    client = _groq_client(api_key)
    filename = os.path.basename(chunk_path)
    is_hindi = language.lower() in {"hinglish", "hindi", "bilingual"}

    def _call(fn, model: str) -> Any:
        with open(chunk_path, "rb") as audio_file:
            def _attempt():
                audio_file.seek(0)
                return fn(file=(filename, audio_file), model=model, response_format=response_format)

            return retry_with_backoff(_attempt, provider="groq", max_attempts=2)

    if is_hindi:
        try:
            return _call(client.audio.translations.create, "whisper-large-v3")
        except Exception:
            pass

    try:
        return _call(client.audio.transcriptions.create, "whisper-large-v3-turbo")
    except Exception:
        return _call(client.audio.transcriptions.create, "whisper-large-v3")


def transcribe_chunk_with_groq(chunk_path: str, api_key: str, language: str = "english") -> Optional[str]:
    return _extract_text(_call_whisper(chunk_path, api_key, language, response_format="text"))


def transcribe_chunk(chunk_path: str, language: str = "english") -> str:
    """Transcribe one audio chunk using server-managed Groq Whisper."""
    settings = get_settings()
    if not settings.groq_api_key:
        raise RuntimeError("Audio transcription requires server-side GROQ_API_KEY configuration.")
    text = transcribe_chunk_with_groq(chunk_path, settings.groq_api_key, language=language)
    return (text or "").strip()


def transcribe_chunk_detailed(chunk_path: str, language: str = "english", offset_sec: float = 0.0) -> Tuple[List[str], float]:
    """Return timestamped transcript lines plus exact chunk duration in seconds."""
    settings = get_settings()
    if not settings.groq_api_key:
        raise RuntimeError("Audio transcription requires server-side GROQ_API_KEY configuration.")
    try:
        res = _call_whisper(chunk_path, settings.groq_api_key, language=language, response_format="verbose_json")
        raw_segments = res.get("segments") if isinstance(res, dict) else getattr(res, "segments", None)
        reported_duration = float((res.get("duration") if isinstance(res, dict) else getattr(res, "duration", 0.0)) or 0.0)
        if raw_segments:
            lines, last_end = _group_segments(raw_segments, offset_sec)
            if lines:
                return lines, max(reported_duration, last_end, 1.0)
        text = _extract_text(res).strip()
        if text:
            span_end = offset_sec + max(reported_duration, 60.0)
            return [f"[{_fmt_mmss(offset_sec)} - {_fmt_mmss(span_end)}] {text}"], max(reported_duration, 60.0)
        return [], reported_duration
    except Exception as exc:
        logger.debug("Whisper verbose_json failed; falling back to plain text: %s", exc)
        text = transcribe_chunk(chunk_path, language=language)
        if not text:
            return [], 0.0
        return [f"[{_fmt_mmss(offset_sec)} - {_fmt_mmss(offset_sec + 599)}] {text}"], 600.0


def transcribe_all(chunks: List[str], language: str = "english", auto_cleanup: bool = True) -> str:
    """Transcribe all audio chunks with accurate [MM:SS - MM:SS] offsets and guaranteed temp cleanup."""
    segments: List[str] = []
    offset_sec = 0.0
    try:
        for chunk in chunks:
            try:
                lines, chunk_duration = transcribe_chunk_detailed(chunk, language=language, offset_sec=offset_sec)
                segments.extend(lines)
                offset_sec += chunk_duration if chunk_duration > 0 else 600.0
            finally:
                if auto_cleanup and os.path.exists(chunk):
                    try:
                        os.remove(chunk)
                    except OSError:
                        pass
    finally:
        if auto_cleanup:
            for remaining in chunks:
                if os.path.exists(remaining):
                    try:
                        os.remove(remaining)
                    except OSError:
                        pass

    return "\n".join(segments).strip()
