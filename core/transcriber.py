"""Speech-to-text transcription for uploaded audio/video files using server-managed Groq Whisper."""

from __future__ import annotations

import os
from typing import List, Optional

from core.config import get_settings, is_cloud_environment
from core.rate_limiter import retry_with_backoff

WHISPER_MODEL = os.getenv("WHISPER_MODEL", "small")
_local_model = None


def load_local_model():
    global _local_model
    if _local_model is None:
        import whisper

        _local_model = whisper.load_model(WHISPER_MODEL)
    return _local_model


def transcribe_chunk_with_groq(chunk_path: str, api_key: str, language: str = "english") -> Optional[str]:
    from groq import Groq

    client = Groq(api_key=api_key)
    is_hindi = language.lower() in {"hinglish", "hindi"}

    with open(chunk_path, "rb") as f:
        file_tuple = (os.path.basename(chunk_path), f.read())

    if is_hindi:
        try:
            res = retry_with_backoff(
                lambda: client.audio.translations.create(
                    file=file_tuple,
                    model="whisper-large-v3",
                    response_format="text",
                ),
                provider="groq",
                max_attempts=2,
            )
            return res if isinstance(res, str) else getattr(res, "text", str(res))
        except Exception:
            pass

    try:
        res = retry_with_backoff(
            lambda: client.audio.transcriptions.create(
                file=file_tuple,
                model="whisper-large-v3-turbo",
                response_format="text",
            ),
            provider="groq",
            max_attempts=2,
        )
        return res if isinstance(res, str) else getattr(res, "text", str(res))
    except Exception:
        res = retry_with_backoff(
            lambda: client.audio.transcriptions.create(
                file=file_tuple,
                model="whisper-large-v3",
                response_format="text",
            ),
            provider="groq",
            max_attempts=2,
        )
        return res if isinstance(res, str) else getattr(res, "text", str(res))


def transcribe_chunk(chunk_path: str, language: str = "english", groq_api_key: Optional[str] = None) -> str:
    """Transcribe chunk using server-managed Groq Whisper (local fallback only on non-cloud dev machines)."""
    _ = groq_api_key  # BYOK removed; always use centralized server key.
    settings = get_settings()
    if settings.groq_api_key:
        text = transcribe_chunk_with_groq(chunk_path, settings.groq_api_key, language=language)
        if text and text.strip():
            return text.strip()

    if is_cloud_environment():
        raise RuntimeError(
            "Cloud audio transcription requires server-side GROQ_API_KEY configuration."
        )

    model = load_local_model()
    task = "translate" if language.lower() in {"hinglish", "hindi"} else "transcribe"
    result = model.transcribe(chunk_path, task=task)
    return result.get("text", "")


def transcribe_all(
    chunks: List[str],
    language: str = "english",
    auto_cleanup: bool = True,
    groq_api_key: Optional[str] = None,
) -> str:
    """Transcribe all audio chunks with [MM:SS] offset markers and guaranteed temp file cleanup."""
    _ = groq_api_key
    segments: List[str] = []
    try:
        for i, chunk in enumerate(chunks):
            try:
                text = transcribe_chunk(chunk, language=language)
                offset_min = i * 10
                if text.strip():
                    segments.append(f"[{offset_min:02d}:00 - {offset_min + 9:02d}:59] {text.strip()}")
            finally:
                if auto_cleanup and os.path.exists(chunk):
                    try:
                        os.remove(chunk)
                    except Exception:
                        pass
    finally:
        if auto_cleanup:
            for remaining in chunks:
                if os.path.exists(remaining):
                    try:
                        os.remove(remaining)
                    except Exception:
                        pass

    return "\n".join(segments).strip()
