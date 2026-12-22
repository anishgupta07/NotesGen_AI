"""Speech-to-text transcription for uploaded audio/video files using server-managed Groq Whisper."""

from __future__ import annotations

import os
from functools import lru_cache
from typing import List, Optional

from core.config import get_settings
from core.security.rate_limiter import retry_with_backoff


@lru_cache(maxsize=2)
def _groq_client(api_key: str):
    from groq import Groq

    return Groq(api_key=api_key)


def _extract_text(res) -> str:
    return res if isinstance(res, str) else getattr(res, "text", str(res))


def transcribe_chunk_with_groq(chunk_path: str, api_key: str, language: str = "english") -> Optional[str]:
    client = _groq_client(api_key)
    filename = os.path.basename(chunk_path)
    is_hindi = language.lower() in {"hinglish", "hindi", "bilingual"}

    def _call(fn, model: str) -> str:
        with open(chunk_path, "rb") as audio_file:
            def _attempt():
                audio_file.seek(0)
                return fn(file=(filename, audio_file), model=model, response_format="text")

            return _extract_text(retry_with_backoff(_attempt, provider="groq", max_attempts=2))

    if is_hindi:
        try:
            return _call(client.audio.translations.create, "whisper-large-v3")
        except Exception:
            pass

    try:
        return _call(client.audio.transcriptions.create, "whisper-large-v3-turbo")
    except Exception:
        return _call(client.audio.transcriptions.create, "whisper-large-v3")


def transcribe_chunk(chunk_path: str, language: str = "english") -> str:
    """Transcribe one audio chunk using server-managed Groq Whisper."""
    settings = get_settings()
    if not settings.groq_api_key:
        raise RuntimeError("Audio transcription requires server-side GROQ_API_KEY configuration.")
    text = transcribe_chunk_with_groq(chunk_path, settings.groq_api_key, language=language)
    return (text or "").strip()


def transcribe_all(chunks: List[str], language: str = "english", auto_cleanup: bool = True) -> str:
    """Transcribe all audio chunks with [MM:SS] offset markers and guaranteed temp file cleanup."""
    segments: List[str] = []
    try:
        for i, chunk in enumerate(chunks):
            try:
                text = transcribe_chunk(chunk, language=language)
                offset_min = i * 10
                if text:
                    segments.append(f"[{offset_min:02d}:00 - {offset_min + 9:02d}:59] {text}")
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
