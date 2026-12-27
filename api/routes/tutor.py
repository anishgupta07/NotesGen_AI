"""Topic-isolated RAG doubt tutor endpoint (supports both SSE streaming and JSON)."""

from __future__ import annotations

import base64
import json
import logging
import re
import uuid
from typing import Any, Dict, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from starlette.concurrency import iterate_in_threadpool, run_in_threadpool

from api.dependencies import get_current_user
from api.schemas import ChatMessageRequest
from core.ai.provider_router import redact_secrets
from core.db import add_message, get_chat, release_chat_usage, reserve_chat_usage, utc_now_iso
from core.rag.isolated_engine import query_isolated_rag, stream_isolated_rag

logger = logging.getLogger("notesgen.api.tutor")
router = APIRouter(tags=["tutor"])

_IMAGE_DATA_URL_RE = re.compile(r"^data:(image/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\s]+)$")
_MAX_IMAGE_BYTES = 2_000_000


def _decode_sketch_image(data_url: Optional[str]) -> Optional[Tuple[bytes, str]]:
    if not data_url:
        return None
    match = _IMAGE_DATA_URL_RE.match(data_url.strip())
    if not match:
        raise HTTPException(status_code=400, detail="Unsupported sketch image format. Use PNG, JPEG, or WebP.")
    mime_type, raw_b64 = match.group(1), match.group(2)
    try:
        img_bytes = base64.b64decode(raw_b64, validate=True)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid base64 sketch image payload.")
    if not img_bytes or len(img_bytes) > _MAX_IMAGE_BYTES:
        raise HTTPException(status_code=400, detail="Sketch image exceeds maximum allowed size (2 MB).")
    return img_bytes, mime_type


@router.post("/api/chats/{chat_id}/chat")
def api_ask_question(
    chat_id: str,
    req: ChatMessageRequest,
    request: Request,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    request_id = getattr(request.state, "request_id", uuid.uuid4().hex[:12])
    chat = get_chat(chat_id, user_id=current_user["id"])
    if not chat:
        raise HTTPException(status_code=404, detail="Lecture not found or access denied.")

    question = req.question.strip()
    if not question:
        raise HTTPException(status_code=400, detail="Question cannot be empty.")

    sketch = _decode_sketch_image(req.image_base64)
    stored_question = f"[Sketch attached]\n{question}" if sketch else question

    reservation = reserve_chat_usage(current_user["id"])
    if not reservation:
        raise HTTPException(status_code=429, detail="Daily doubt-tutor chat limit reached.")

    inputs = dict(
        chat_id=chat_id,
        question=question,
        video_title=chat["title"],
        language=chat.get("language", "english"),
        recent_history=chat.get("messages", [])[-4:],
        user_id=current_user["id"],
        chat=chat,
        image_bytes=sketch[0] if sketch else None,
        image_mime=sketch[1] if sketch else None,
        chapter_title=req.chapter_title.strip() if req.chapter_title else None,
        langsmith_extra={"metadata": {"request_id": request_id, "chat_id": chat_id, "has_sketch": bool(sketch)}, "tags": ["doubt_tutor"]},
    )

    if "text/event-stream" in request.headers.get("accept", ""):
        def event(**payload):
            return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"

        pending_user = {
            "id": f"pending-{request_id}",
            "chat_id": chat_id,
            "role": "user",
            "content": stored_question,
            "created_at": utc_now_iso(),
        }

        async def stream_answer():
            saved = False
            try:
                yield event(type="start", user_message=pending_user)
                parts = []
                async for delta in iterate_in_threadpool(stream_isolated_rag(**inputs)):
                    parts.append(delta)
                    yield event(type="delta", text=delta)
                answer = "".join(parts).strip()
                if not answer:
                    raise ValueError("No answer received")
                user_msg = await run_in_threadpool(add_message, chat_id, "user", stored_question)
                reply = await run_in_threadpool(add_message, chat_id, "assistant", answer)
                saved = True
                yield event(type="done", user_message=user_msg, assistant_message=reply)
            except Exception as exc:
                logger.warning("Tutor stream interrupted, request %s err=%s", request_id, redact_secrets(str(exc)))
                yield event(type="error", message=str(exc) if "Gemini vision" in str(exc) else "Answer interrupted. Please try again.")
            finally:
                if not saved:
                    await run_in_threadpool(release_chat_usage, reservation)

        return StreamingResponse(
            stream_answer(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"},
        )

    try:
        answer = query_isolated_rag(**inputs)
    except Exception as exc:
        release_chat_usage(reservation)
        logger.error(
            "RAG chat failed request_id=%s chat_id=%s err=%s",
            request_id,
            chat_id,
            redact_secrets(str(exc)),
            exc_info=True,
        )
        raise HTTPException(
            status_code=502,
            detail=f"The doubt tutor is temporarily unavailable (ref: {request_id}). Please try again in a moment.",
        )

    user_msg = add_message(chat_id, "user", stored_question)
    bot_msg = add_message(chat_id, "assistant", answer)
    return {"user_message": user_msg, "assistant_message": bot_msg, "trace_id": request_id}
