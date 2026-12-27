"""Centralized server-managed AI provider router, cross-provider fallback, and LangSmith observability."""

from __future__ import annotations

import logging
import os
import re
from typing import Any, Dict, List, Optional, Tuple

from core.config import DEFAULT_GROQ_MODEL_POOL, get_settings

logger = logging.getLogger("notesgen.providers")

_SECRET_PATTERN = re.compile(r"(AIza[0-9A-Za-z\-_]{20,}|gsk_[0-9A-Za-z]{16,}|lsv2_[0-9A-Za-z_]{16,})")


def redact_secrets(text: str) -> str:
    """Redact accidental API key patterns from logs or error messages."""
    if not text:
        return ""
    return _SECRET_PATTERN.sub("[REDACTED_KEY]", str(text))


def setup_langsmith_tracing() -> bool:
    """Configure server-side LangSmith tracing for both LangChain and wrapped google-genai SDK calls."""
    settings = get_settings()
    if settings.langchain_tracing_v2 and settings.langchain_api_key:
        os.environ["LANGCHAIN_TRACING_V2"] = "true"
        os.environ["LANGSMITH_TRACING"] = "true"
        os.environ["LANGCHAIN_API_KEY"] = settings.langchain_api_key
        os.environ["LANGSMITH_API_KEY"] = settings.langchain_api_key
        os.environ["LANGCHAIN_ENDPOINT"] = settings.langchain_endpoint
        os.environ["LANGSMITH_ENDPOINT"] = settings.langchain_endpoint
        os.environ["LANGCHAIN_PROJECT"] = settings.langchain_project
        os.environ["LANGSMITH_PROJECT"] = settings.langchain_project
        return True
    os.environ["LANGCHAIN_TRACING_V2"] = "false"
    os.environ["LANGSMITH_TRACING"] = "false"
    return False


def get_langsmith_status() -> Dict[str, Any]:
    settings = get_settings()
    active = settings.has_langsmith()
    return {
        "active": active,
        "project": settings.langchain_project if active else None,
    }


def get_gemini_client(timeout_ms: int = 45000):
    """Return an official google-genai Client wrapped with LangSmith tracing when enabled."""
    settings = get_settings()
    if not settings.gemini_api_key:
        raise ValueError("Server Gemini API key is not configured.")
    from google import genai
    from google.genai import types

    client = genai.Client(
        api_key=settings.gemini_api_key,
        http_options=types.HttpOptions(timeout=timeout_ms),
    )
    if settings.has_langsmith():
        try:
            from langsmith.wrappers import wrap_gemini
            client = wrap_gemini(client, chat_name="NotesGen-Gemini")
        except Exception as exc:
            logger.debug("wrap_gemini skipped: %s", exc)
    return client


def get_groq_chat_model(
    temperature: float = 0.2,
    model: Optional[str] = None,
    max_tokens: int = 2400,
    enable_fallbacks: bool = True,
):
    """Return server-managed ChatGroq instance with optional model-pool fallback."""
    settings = get_settings()
    if not settings.groq_api_key:
        raise ValueError("Server Groq API key is not configured.")
    from langchain_groq import ChatGroq

    chosen = model or settings.groq_model
    primary = ChatGroq(
        model=chosen,
        groq_api_key=settings.groq_api_key,
        temperature=temperature,
        max_tokens=max_tokens,
        max_retries=0,
        timeout=min(settings.provider_timeout_seconds, 60),
    )
    if not enable_fallbacks or model is not None:
        return primary

    fallbacks = [
        ChatGroq(
            model=fb,
            groq_api_key=settings.groq_api_key,
            temperature=temperature,
            max_tokens=max_tokens,
            max_retries=0,
            timeout=min(settings.provider_timeout_seconds, 60),
        )
        for fb in DEFAULT_GROQ_MODEL_POOL
        if fb != chosen
    ]
    return primary.with_fallbacks(fallbacks) if fallbacks else primary


def get_text_llm(
    temperature: float = 0.2,
    light: bool = False,
    max_tokens: int = 2400,
    prefer_provider: Optional[str] = None,
    exclude_providers: Optional[set[str]] = None,
):
    """Return the best available server-managed LangChain text chat model with cross-provider fallback."""
    settings = get_settings()
    excluded = exclude_providers or set()

    candidates = []
    order = ["gemini", "groq"] if prefer_provider == "gemini" else ["groq", "gemini"]

    for provider in order:
        if provider in excluded:
            continue
        if provider == "gemini" and settings.has_gemini():
            from langchain_google_genai import ChatGoogleGenerativeAI

            for gm in settings.get_gemini_model_candidates(light=light):
                candidates.append(
                    ChatGoogleGenerativeAI(
                        model=gm,
                        google_api_key=settings.gemini_api_key,
                        temperature=temperature,
                        max_tokens=max_tokens,
                        max_retries=0,
                    )
                )
        elif provider == "groq" and settings.has_groq():
            model_name = settings.groq_light_model if light else settings.groq_model
            candidates.append(
                get_groq_chat_model(
                    temperature=temperature,
                    model=model_name if light else None,
                    max_tokens=max_tokens,
                    enable_fallbacks=not light,
                )
            )

    if not candidates:
        raise ValueError(
            "No AI provider credentials are configured on the server. "
            "Administrator must configure GEMINI_API_KEY and/or GROQ_API_KEY."
        )
    if len(candidates) == 1:
        return candidates[0]
    return candidates[0].with_fallbacks(candidates[1:])


def stream_text(content: Any) -> str:
    """Keep spaces and newlines between model chunks, excluding non-text blocks."""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "".join(
            block if isinstance(block, str) else block["text"]
            for block in content
            if isinstance(block, str) or (
                isinstance(block, dict) and block.get("type", "text") == "text"
                and isinstance(block.get("text"), str)
            )
        )
    return ""


def extract_text_from_llm_response(content: Any) -> str:
    """Normalize LangChain AIMessage.content (str or list of content blocks) into plain text."""
    if content is None:
        return ""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts = [
            item if isinstance(item, str) else item["text"]
            for item in content
            if isinstance(item, str) or (isinstance(item, dict) and isinstance(item.get("text"), str))
        ]
        return "\n".join(p for p in parts if p).strip()
    return str(content)


def build_thinking_config(model_name: str, *, light: bool = False):
    """Select the model-appropriate Gemini thinking parameter without mixing budget and level."""
    from google.genai import types

    lower = (model_name or "").lower()
    if "gemini-2.5" in lower:
        return types.ThinkingConfig(thinking_budget=0 if light else 2048)
    if "gemini-3" in lower or "gemini-4" in lower:
        level = types.ThinkingLevel.LOW if light else types.ThinkingLevel.MEDIUM
        return types.ThinkingConfig(thinking_level=level)
    return None


def log_gemini_generation_meta(response: Any, model_name: str, step_name: str) -> None:
    """Log finishReason, thoughtsTokenCount, and candidatesTokenCount to catch truncation early."""
    finish_reason = None
    candidates = getattr(response, "candidates", None)
    if isinstance(candidates, (list, tuple)) and candidates:
        raw_reason = getattr(candidates[0], "finish_reason", None)
        finish_reason = getattr(raw_reason, "name", None) or (str(raw_reason) if raw_reason is not None else None)
    meta = getattr(response, "usage_metadata", None)
    raw_thoughts = getattr(meta, "thoughts_token_count", 0) if meta and not isinstance(meta, dict) else 0
    raw_candidates = getattr(meta, "candidates_token_count", 0) if meta and not isinstance(meta, dict) else 0
    thoughts_tokens = int(raw_thoughts) if isinstance(raw_thoughts, (int, float)) else 0
    candidate_tokens = int(raw_candidates) if isinstance(raw_candidates, (int, float)) else 0
    logger.info(
        "[GeminiMeta] step=%s model=%s finishReason=%s thoughtsTokenCount=%d candidatesTokenCount=%d",
        step_name, model_name, finish_reason or "-", thoughts_tokens, candidate_tokens,
    )
    if finish_reason and "MAX_TOKENS" in finish_reason.upper():
        logger.warning(
            "[GeminiTruncated] step=%s model=%s hit MAX_TOKENS (thoughts=%d candidates=%d)",
            step_name, model_name, thoughts_tokens, candidate_tokens,
        )


def invoke_gemini_text(
    system_prompt: str,
    user_prompt: str,
    temperature: float = 0.2,
    max_tokens: int = 1500,
    light: bool = False,
    step_name: str = "Text Generation",
) -> Tuple[str, str]:
    """Invoke Gemini text generation across free-tier fallback models with LangSmith tracing."""
    from google.genai import types

    settings = get_settings()
    client = get_gemini_client(timeout_ms=35000)
    last_err: Optional[Exception] = None

    for model_name in settings.get_gemini_model_candidates(light=light):
        try:
            resp = client.models.generate_content(
                model=model_name,
                contents=user_prompt,
                config=types.GenerateContentConfig(
                    system_instruction=system_prompt,
                    temperature=temperature,
                    max_output_tokens=max_tokens,
                ),
            )
            extract_and_log_token_usage(resp, model_name=model_name, step_name=step_name)
            return (resp.text or "").strip(), model_name
        except Exception as exc:
            last_err = exc
            log_rate_limit_diagnostic(exc, model_name)
            continue

    raise RuntimeError(f"All Gemini models failed: {redact_secrets(str(last_err))}")


def invoke_gemini_vision(
    system_prompt: str,
    user_prompt: str,
    image_bytes: bytes,
    image_mime: str,
    temperature: float = 0.25,
    max_tokens: int = 1500,
    step_name: str = "Sketch Review",
) -> Tuple[str, str]:
    """Invoke Gemini multimodal vision for whiteboard sketch critique."""
    from google.genai import types

    settings = get_settings()
    if not settings.has_gemini():
        raise ValueError("Sketch review requires Gemini vision to be configured on the server.")
    client = get_gemini_client(timeout_ms=45000)
    last_err: Optional[Exception] = None
    part = types.Part.from_bytes(data=image_bytes, mime_type=image_mime)

    for model_name in settings.get_gemini_model_candidates(light=False):
        try:
            resp = client.models.generate_content(
                model=model_name,
                contents=[part, user_prompt],
                config=types.GenerateContentConfig(
                    system_instruction=system_prompt,
                    temperature=temperature,
                    max_output_tokens=max_tokens,
                ),
            )
            extract_and_log_token_usage(resp, model_name=model_name, step_name=step_name)
            return (resp.text or "").strip(), model_name
        except Exception as exc:
            last_err = exc
            log_rate_limit_diagnostic(exc, model_name)
            continue

    raise RuntimeError(f"All Gemini vision models failed: {redact_secrets(str(last_err))}")


def extract_and_log_token_usage(
    response: Any,
    model_name: str = "Unknown",
    step_name: str = "Generation",
    job_id: Optional[str] = None,
    cache_hit: bool = False,
) -> Dict[str, Any]:
    """Extract token telemetry safely without logging private user text or keys."""
    usage: Dict[str, int] = {}
    if hasattr(response, "usage_metadata") and response.usage_metadata:
        meta = response.usage_metadata
        if isinstance(meta, dict):
            usage = {
                "prompt_tokens": int(meta.get("input_tokens") or 0),
                "completion_tokens": int(meta.get("output_tokens") or 0),
                "total_tokens": int(meta.get("total_tokens") or 0),
            }
        else:
            usage = {
                "prompt_tokens": int(getattr(meta, "prompt_token_count", 0) or 0),
                "completion_tokens": int(getattr(meta, "candidates_token_count", 0) or 0),
                "total_tokens": int(getattr(meta, "total_token_count", 0) or 0),
            }
    elif hasattr(response, "response_metadata") and response.response_metadata:
        raw_usage = response.response_metadata.get("token_usage", {})
        usage = {
            "prompt_tokens": int(raw_usage.get("prompt_tokens") or 0),
            "completion_tokens": int(raw_usage.get("completion_tokens") or 0),
            "total_tokens": int(raw_usage.get("total_tokens") or 0),
        }

    prompt_tokens = usage.get("prompt_tokens", 0)
    completion_tokens = usage.get("completion_tokens", 0)
    total_tokens = usage.get("total_tokens") or prompt_tokens + completion_tokens
    if total_tokens and not cache_hit:
        try:
            from core.db.model_usage import record
            metadata = getattr(response, "response_metadata", None) or {}
            model = metadata.get("model_name") or metadata.get("model") or model_name
            if "gemini" in model.lower():
                provider = "Gemini"
            elif model == "stream":
                provider = "Other"
            else:
                provider = "Groq"
            record(provider, model, step_name, total_tokens, prompt_tokens, completion_tokens)
        except Exception:
            logger.warning("Could not record model usage")

    logger.info(
        "[Telemetry] step=%s job=%s model=%s cache_hit=%s prompt=%d completion=%d total=%d",
        step_name,
        job_id or "-",
        model_name,
        cache_hit,
        prompt_tokens,
        completion_tokens,
        total_tokens,
    )
    return {
        "prompt_tokens": prompt_tokens,
        "completion_tokens": completion_tokens,
        "total_tokens": total_tokens,
    }


def log_rate_limit_diagnostic(error: Exception, model_name: str) -> str:
    err_str = redact_secrets(str(error))
    lower = err_str.lower()
    if "rate limit" in lower or "429" in lower or "tpm" in lower or "resource_exhausted" in lower:
        logger.warning("[RateLimit] model=%s hit quota/rate-limit: %s", model_name, err_str[:240])
        return "TPM_RATE_LIMIT"
    if "404" in lower or "does not exist" in lower:
        logger.warning("[ModelNotFound] model=%s unavailable: %s", model_name, err_str[:240])
        return "MODEL_NOT_FOUND"
    logger.warning("[ProviderError] model=%s err=%s", model_name, err_str[:240])
    return "UNKNOWN_ERROR"


setup_langsmith_tracing()
