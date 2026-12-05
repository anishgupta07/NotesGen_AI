"""Local audio/video file processing for user uploads (zero-RAM FFmpeg conversion & chunking)."""

from __future__ import annotations

import os
import shutil
import subprocess
import uuid
from pathlib import Path
from typing import List, Optional

import static_ffmpeg

static_ffmpeg.add_paths()

from core.config import get_settings

ALLOWED_MEDIA_EXTENSIONS = {".mp3", ".wav", ".m4a", ".mp4", ".webm", ".ogg", ".flac", ".aac", ".mkv"}


def get_downloads_dir() -> str:
    settings = get_settings()
    settings.ensure_directories()
    return str(settings.data_dir / "downloads")


def cleanup_downloads_dir(preserve_paths: Optional[List[str]] = None) -> None:
    """Remove temporary audio/upload files in data/downloads."""
    download_dir = get_downloads_dir()
    preserved = {os.path.abspath(p) for p in (preserve_paths or []) if p}
    if not os.path.exists(download_dir):
        return
    for item in os.listdir(download_dir):
        item_path = os.path.join(download_dir, item)
        if os.path.abspath(item_path) in preserved:
            continue
        if os.path.isfile(item_path):
            try:
                os.remove(item_path)
            except Exception:
                pass


def validate_uploaded_media_filename(filename: Optional[str]) -> str:
    ext = os.path.splitext(filename or "")[1].lower()
    if ext not in ALLOWED_MEDIA_EXTENSIONS:
        raise ValueError(
            f"Unsupported file type '{ext or 'unknown'}'. Allowed formats: {', '.join(sorted(ALLOWED_MEDIA_EXTENSIONS))}."
        )
    return ext


def convert_to_mp3(input_path: str) -> str:
    """Convert an uploaded local audio/video file to lightweight 64kbps mono 16kHz MP3 via FFmpeg."""
    download_dir = get_downloads_dir()
    file_id = f"upload_{uuid.uuid4().hex[:8]}"
    output_path = os.path.join(download_dir, f"{file_id}.mp3")
    ffmpeg_exe = shutil.which("ffmpeg") or "ffmpeg"
    cmd = [
        ffmpeg_exe,
        "-y",
        "-i",
        input_path,
        "-vn",
        "-ar",
        "16000",
        "-ac",
        "1",
        "-b:a",
        "64k",
        output_path,
    ]
    try:
        subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True, check=True)
    except subprocess.CalledProcessError as exc:
        stderr = (exc.stderr or "").strip()
        detail = stderr.splitlines()[-1] if stderr else "FFmpeg failed while converting the uploaded file."
        raise RuntimeError(detail) from exc
    return output_path


def chunk_audio(audio_path: str, max_chunk_mb: int = 22) -> List[str]:
    """Split large MP3 files into <= 22MB / 10-minute chunks via streaming FFmpeg."""
    if not os.path.exists(audio_path):
        return []

    file_size_mb = os.path.getsize(audio_path) / (1024 * 1024)
    if file_size_mb <= max_chunk_mb:
        return [audio_path]

    ffmpeg_exe = shutil.which("ffmpeg") or "ffmpeg"
    base_name = os.path.splitext(audio_path)[0]
    output_pattern = f"{base_name}_part_%03d.mp3"

    cmd = [
        ffmpeg_exe,
        "-y",
        "-i",
        audio_path,
        "-f",
        "segment",
        "-segment_time",
        "600",
        "-c",
        "copy",
        output_pattern,
    ]
    subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)

    chunk_dir = os.path.dirname(audio_path)
    prefix = os.path.basename(base_name) + "_part_"
    chunks = sorted(
        os.path.join(chunk_dir, f)
        for f in os.listdir(chunk_dir)
        if f.startswith(prefix) and f.endswith(".mp3")
    )
    if chunks:
        try:
            os.remove(audio_path)
        except Exception:
            pass
        return chunks
    return [audio_path]


def cleanup_audio_files(file_paths: List[str]) -> None:
    for path in file_paths:
        if path and os.path.exists(path):
            try:
                os.remove(path)
            except Exception:
                pass


def process_uploaded_media(file_path: str) -> List[str]:
    """Convert an uploaded local audio/video file into compressed 10-minute MP3 chunks."""
    if not os.path.exists(file_path):
        raise ValueError("Uploaded file could not be found on disk.")
    cleanup_downloads_dir(preserve_paths=[file_path])
    mp3_path = convert_to_mp3(file_path)
    return chunk_audio(mp3_path)


# Backward-compatible alias for local file paths only (never downloads YouTube URLs to bypass restrictions).
def process_input(source: str) -> List[str]:
    if source.startswith(("http://", "https://")):
        raise ValueError(
            "Direct URL audio downloading is disabled. Please use a supported YouTube URL or upload an audio/video file."
        )
    return process_uploaded_media(source)
