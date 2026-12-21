"""Subject folders, concept bookmarks, personal notes, and practice history routes."""

from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException

from api.dependencies import get_current_user
from api.schemas import BookmarkRequest, FolderRequest, PersonalNoteRequest, PracticeAttemptRequest
from core.db import (
    chat_exists,
    create_bookmark,
    create_folder,
    delete_bookmark,
    delete_folder,
    list_bookmarks,
    list_folders,
    list_practice_attempts,
    rename_folder,
    save_practice_attempt,
    upsert_personal_note,
)

router = APIRouter(tags=["library"])


@router.get("/api/folders")
def api_list_folders(current_user: Dict[str, Any] = Depends(get_current_user)):
    return list_folders(current_user["id"])


@router.post("/api/folders")
def api_create_folder(req: FolderRequest, current_user: Dict[str, Any] = Depends(get_current_user)):
    return create_folder(current_user["id"], req.name, req.subject)


@router.patch("/api/folders/{folder_id}")
def api_rename_folder(
    folder_id: str,
    req: FolderRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    updated = rename_folder(folder_id, current_user["id"], req.name)
    if not updated:
        raise HTTPException(status_code=404, detail="Folder not found.")
    return updated


@router.delete("/api/folders/{folder_id}")
def api_delete_folder(folder_id: str, current_user: Dict[str, Any] = Depends(get_current_user)):
    if not delete_folder(folder_id, current_user["id"]):
        raise HTTPException(status_code=404, detail="Folder not found.")
    return {"success": True}


@router.get("/api/bookmarks")
def api_list_bookmarks(
    chat_id: Optional[str] = None,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    return list_bookmarks(current_user["id"], chat_id=chat_id)


@router.post("/api/bookmarks")
def api_create_bookmark(req: BookmarkRequest, current_user: Dict[str, Any] = Depends(get_current_user)):
    if not chat_exists(req.chat_id, user_id=current_user["id"]):
        raise HTTPException(status_code=404, detail="Lecture not found or access denied.")
    return create_bookmark(
        user_id=current_user["id"],
        chat_id=req.chat_id,
        chapter_id=req.chapter_id,
        concept_id=req.concept_id,
        title=req.title,
        note=req.note,
        timestamp_sec=req.timestamp_sec,
    )


@router.delete("/api/bookmarks/{bookmark_id}")
def api_delete_bookmark(bookmark_id: str, current_user: Dict[str, Any] = Depends(get_current_user)):
    if not delete_bookmark(bookmark_id, current_user["id"]):
        raise HTTPException(status_code=404, detail="Bookmark not found.")
    return {"success": True}


@router.put("/api/chats/{chat_id}/personal-notes")
def api_save_personal_note(
    chat_id: str,
    req: PersonalNoteRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    if not chat_exists(chat_id, user_id=current_user["id"]):
        raise HTTPException(status_code=404, detail="Lecture not found or access denied.")
    return upsert_personal_note(current_user["id"], chat_id, req.chapter_id, req.content)


@router.post("/api/chats/{chat_id}/practice/attempt")
def api_save_practice_attempt(
    chat_id: str,
    req: PracticeAttemptRequest,
    current_user: Dict[str, Any] = Depends(get_current_user),
):
    if not chat_exists(chat_id, user_id=current_user["id"]):
        raise HTTPException(status_code=404, detail="Lecture not found or access denied.")
    return save_practice_attempt(
        user_id=current_user["id"],
        chat_id=chat_id,
        question_id=req.question_id,
        concept_id=req.concept_id,
        selected_answer=req.selected_answer,
        is_correct=req.is_correct,
        needs_revision=req.needs_revision,
    )


@router.get("/api/practice/history")
def api_practice_history(current_user: Dict[str, Any] = Depends(get_current_user)):
    return list_practice_attempts(current_user["id"])
