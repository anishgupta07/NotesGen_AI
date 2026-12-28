"""Request validation schemas for all FastAPI endpoints."""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class RegisterRequest(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    email: str = Field(min_length=3, max_length=160)
    password: str


class ForgotPasswordRequest(BaseModel):
    email: str = Field(max_length=160)


class ResetPasswordRequest(BaseModel):
    token: str
    password: str


class LoginRequest(BaseModel):
    email: str
    password: str


class UpdatePreferencesRequest(BaseModel):
    theme_preference: Optional[str] = None
    notes_font_preference: Optional[str] = None


class PlaylistDiscoverRequest(BaseModel):
    url: str


class VideoInspectRequest(BaseModel):
    url: str


class GenerateNotesRequest(BaseModel):
    url: str
    language: str = "english"
    style: str = "detailed"
    timeline_mode: str = "full"
    start_time: Optional[str] = None
    end_time: Optional[str] = None
    subject_hint: Optional[str] = None
    folder_id: Optional[str] = None
    force_regenerate: bool = False


class PlaylistQueueRequest(BaseModel):
    urls: List[str]
    language: str = "english"
    style: str = "detailed"
    subject_hint: Optional[str] = None
    folder_id: Optional[str] = None


class UpdateChatRequest(BaseModel):
    title: Optional[str] = None
    subject: Optional[str] = None
    folder_id: Optional[str] = None
    last_chapter_id: Optional[str] = None
    progress: Optional[Dict[str, Any]] = None


class FlowRequest(BaseModel):
    concept_id: str = Field(min_length=1, max_length=256)
    index: Optional[int] = Field(default=None, ge=0)


class SavedDiagram(BaseModel):
    title: str = Field(min_length=1, max_length=400)
    image: str = Field(pattern=r"^https://upload\.wikimedia\.org/wikipedia/commons/", max_length=2048)
    source: str = Field(pattern=r"^https://commons\.wikimedia\.org/wiki/", max_length=2048)
    author: str = Field(max_length=2000)
    license: str = Field(max_length=400)


class DiagramSelection(BaseModel):
    concept_id: str = Field(min_length=1, max_length=256)
    diagram: Optional[SavedDiagram]


class FolderRequest(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    subject: Optional[str] = None


class BookmarkRequest(BaseModel):
    chat_id: str
    chapter_id: Optional[str] = None
    concept_id: Optional[str] = None
    title: str = Field(min_length=1, max_length=160)
    note: Optional[str] = None
    timestamp_sec: Optional[int] = None


class PersonalNoteRequest(BaseModel):
    chapter_id: str = "general"
    content: str = ""


class PracticeAttemptRequest(BaseModel):
    question_id: str
    concept_id: Optional[str] = None
    selected_answer: Optional[str] = None
    is_correct: bool = False
    needs_revision: bool = False


class ChatMessageRequest(BaseModel):
    question: str = Field(min_length=1, max_length=2000)
    image_base64: Optional[str] = Field(default=None, max_length=3_000_000)
    chapter_title: Optional[str] = Field(default=None, max_length=200)
