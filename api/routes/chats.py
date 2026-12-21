"""Lecture (chat) CRUD, concept flow generation, diagram saving, and PDF export routes."""

from __future__ import annotations

import re
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response

from api.dependencies import get_current_user
from api.schemas import DiagramSelection, FlowRequest, UpdateChatRequest
from core.ai.notes_generator import generate_concept_flow
from core.config import get_settings
from core.db import (
    delete_chat,
    get_all_chats,
    get_chat,
    list_bookmarks,
    list_personal_notes,
    list_practice_attempts,
    postgres_enabled,
    release_chat_usage,
    reserve_chat_usage,
    save_concept_flow,
    save_note_diagram,
    update_chat_metadata,
)
from core.media.pdf_exporter import generate_lecture_pdf_bytes

router = APIRouter(tags=["chats"])


@router.get("/api/chats")
def list_chats(q: Optional[str] = None, current_user: Dict[str, Any] = Depends(get_current_user)):
    return get_all_chats(user_id=current_user["id"], search=q)


@router.get("/api/chats/{chat_id}")
def api_get_chat(chat_id: str, current_user: Dict[str, Any] = Depends(get_current_user)):
    chat = get_chat(chat_id, user_id=current_user["id"])
    if not chat:
        raise HTTPException(status_code=404, detail="Lecture not found or access denied.")
    chat["bookmarks"] = list_bookmarks(current_user["id"], chat_id=chat_id)
    chat["personal_notes"] = list_personal_notes(current_user["id"], chat_id=chat_id)
    chat["practice_attempts"] = list_practice_attempts(current_user["id"], chat_id=chat_id)
    return chat


@router.post("/api/chats/{chat_id}/flow")
def create_flow(
    chat_id: str,
    req: FlowRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    uid = current_user["id"]
    chat = get_chat(chat_id, user_id=uid)
    doc = (chat or {}).get("structured_notes") or {}
    concept = next(
        (c for ch in doc.get("chapters", []) for c in ch.get("concepts", []) if c.get("id") == req.concept_id),
        None,
    )
    if not concept:
        raise HTTPException(404, "Concept unavailable.")
    indices = [i for i, b in enumerate(concept.get("blocks", [])) if b.get("flow")]
    if (req.index is None and indices) or (req.index is not None and req.index not in indices):
        raise HTTPException(409, "The notes changed. Refresh and try again.")
    reservation = reserve_chat_usage(uid)
    if not reservation:
        raise HTTPException(429, "Daily tutor limit reached.")
    try:
        flow = generate_concept_flow(concept, chat.get("language") or "english")
        block = dict(type="diagram", diagramType="flow", sourceType="ai_explanation", flow=flow.model_dump())
        blocks = save_concept_flow(chat_id, uid, req.concept_id, req.index, block)
        if blocks is None:
            raise HTTPException(409, "The notes changed. Refresh and try again.")
        return {"blocks": blocks}
    except HTTPException:
        release_chat_usage(reservation)
        raise
    except Exception as exc:
        release_chat_usage(reservation)
        raise HTTPException(502, "Could not draw a reliable flow for this concept. Your notes are unchanged.") from exc


@router.put("/api/chats/{chat_id}/diagram")
def set_diagram(
    chat_id: str,
    req: DiagramSelection,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    data = req.diagram.model_dump() if req.diagram else None
    if not save_note_diagram(chat_id, current_user["id"], req.concept_id, data):
        raise HTTPException(status_code=404, detail="Concept not found.")
    return {"success": True}


@router.patch("/api/chats/{chat_id}")
def api_update_chat(
    chat_id: str,
    req: UpdateChatRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    updated = update_chat_metadata(
        chat_id=chat_id,
        user_id=current_user["id"],
        title=req.title,
        subject=req.subject,
        folder_id=req.folder_id,
        last_chapter_id=req.last_chapter_id,
        progress=req.progress,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Lecture not found or access denied.")
    return updated


@router.delete("/api/chats/{chat_id}")
def api_delete_chat(chat_id: str, current_user: Dict[str, Any] = Depends(get_current_user)):
    if not delete_chat(chat_id, user_id=current_user["id"]):
        raise HTTPException(status_code=404, detail="Lecture not found or access denied.")
    vec_file = get_settings().data_dir / "vector_db" / f"{re.sub(r'[^a-zA-Z0-9_]', '_', chat_id)}.json"
    if not postgres_enabled() and vec_file.exists():
        try:
            vec_file.unlink()
        except OSError:
            pass
    return {"success": True}


@router.get("/api/chats/{chat_id}/export-pdf")
def api_export_pdf(
    chat_id: str,
    theme: str = "light",
    style: str = "standard",
    mode: str = "detailed",
    chapter_id: Optional[str] = None,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    chat = get_chat(chat_id, user_id=current_user["id"])
    if not chat:
        raise HTTPException(status_code=404, detail="Lecture not found or access denied.")
    safe_theme = theme if theme in {"light", "dark"} else "light"
    safe_style = style if style in {"standard", "handwritten"} else "standard"
    safe_mode = mode if mode in {"detailed", "revision"} else "detailed"
    pdf_bytes = generate_lecture_pdf_bytes(
        chat=chat,
        theme=safe_theme,
        style_mode=safe_style,
        export_mode=safe_mode,
        chapter_id=chapter_id,
    )
    safe_name = re.sub(r"[^a-zA-Z0-9_-]", "_", chat.get("title") or "NotesGen_Notes")[:60]
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{safe_name}_{safe_mode}.pdf"'},
    )
