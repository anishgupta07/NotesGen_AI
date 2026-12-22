from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

import pytest

from core.jobs import manager as jobs
from core.media.audio_processor import cleanup_upload, get_downloads_dir
from core.jobs.cache import build_cache_key
from core.db import create_user, reserve_chat_usage
from core.ai.notes_generator import _slice_evidence_for_chapter, _evidence_windows
from core.security.rate_limiter import QuotaExceededError


def test_upload_cleanup_is_scoped(isolated_env):
    root = Path(get_downloads_dir())
    for name in ["job-first", "job-second"]:
        (root / name).mkdir()
        (root / name / "source.mp4").touch()
    cleanup_upload(str(root / "job-first/source.mp4"))
    assert not (root / "job-first").exists()
    assert (root / "job-second/source.mp4").exists()


def test_sparse_late_evidence_does_not_use_intro():
    text = "[00:00] INTRO" + "x" * 23000 + "\n[50:00] Dijkstra"
    windows = _evidence_windows(text)
    assert len(windows) >= 3 and max(map(len, windows)) <= 10500
    assert "Dijkstra" in windows[-1]
    assert "INTRO" not in _slice_evidence_for_chapter(text, 3000, 3100)
    with pytest.raises(ValueError):
        _slice_evidence_for_chapter(text, 1500, 1550)


def test_personalization_separates_cache(isolated_env):
    assert build_cache_key("notes", "abc", subject_hint="Physics") != build_cache_key(
        "notes", "abc", subject_hint="Maths"
    )


def test_quota_admission_is_atomic(isolated_env):
    uid = create_user("C", "c@example.org", "unused")["id"]
    def submit(i):
        try:
            return jobs.enqueue_youtube_job(uid, f"https://youtu.be/8hly31xKli{i}")
        except QuotaExceededError:
            return None
    with patch.object(jobs._EXECUTOR, "submit"), ThreadPoolExecutor(8) as pool:
        assert sum(bool(x) for x in pool.map(submit, range(8))) == 1
        assert sum(bool(x) for x in pool.map(reserve_chat_usage, [uid] * 12)) == 5


def test_exact_timestamp_can_retrieve_outside_top_keywords():
    from langchain_core.documents import Document
    from core.rag.retrieval import retrieve_relevant_documents
    docs = [Document(page_content=f"Lecture segment {i}",
                     metadata={"start_time": i * 60, "end_time": i * 60 + 59}) for i in range(30)]
    assert retrieve_relevant_documents(docs, "What happens at 23:45?", k=1) == [docs[23]]


def test_real_ffmpeg_uses_only_upload_workspace(isolated_env):
    import wave
    from core.media.audio_processor import process_uploaded_media
    directory = Path(get_downloads_dir()) / "job-audio"
    directory.mkdir()
    path = directory / "source.wav"
    with wave.open(str(path), "wb") as audio:
        audio.setparams((1, 2, 16000, 0, "NONE", ""))
        audio.writeframes(bytes(32000))
    chunks = process_uploaded_media(str(path))
    assert chunks and all(Path(chunk).parent == directory for chunk in chunks)
    cleanup_upload(str(path))
    assert not directory.exists()
