from unittest.mock import Mock, patch

import pytest

from core.ai import gemini_video as video
from core.db import model_usage


@pytest.mark.parametrize(("failure", "expected"), [
    ("504 DEADLINE_EXCEEDED", "timed out"),
    ("503 UNAVAILABLE: high demand", "temporarily unavailable"),
    ("400 The input token count exceeds the maximum number of tokens", "input limit"),
    ("429 RESOURCE_EXHAUSTED", "request limit"),
    ("403 Permission denied", "could not analyze"),
])
def test_service_errors_are_not_private_video_errors(failure, expected):
    message = video._video_error(RuntimeError(failure))
    assert expected in message
    assert "private" not in message


def test_video_request_budget_and_offsets(isolated_env):
    client = Mock()
    client.models.generate_content.return_value.text = '{"segments":[]}'
    with patch.object(video, "get_gemini_client", return_value=client) as get_client, \
         patch.object(video, "extract_and_log_token_usage"):
        video.analyze_youtube_video_with_gemini("https://youtu.be/8hly31xKli0")
        get_client.assert_called_once_with(timeout_ms=180000)
        request = client.models.generate_content.call_args.kwargs
        assert request["contents"].parts[0].video_metadata.fps == 0.5
        assert request["config"].media_resolution.value == "MEDIA_RESOLUTION_LOW"
        video.analyze_youtube_video_with_gemini("https://youtu.be/8hly31xKli0", "02:00", "05:00",
                                               reduced_sampling=True)
        meta = client.models.generate_content.call_args.kwargs["contents"].parts[0].video_metadata
        assert (meta.start_offset, meta.end_offset, meta.fps) == ("120s", "300s", 0.25)


def test_clip_repair_and_timeout_count_only_one_video_response(isolated_env, monkeypatch):
    monkeypatch.setenv("GEMINI_DAILY_VIDEO_MINUTES", "2")
    client = Mock()
    client.models.generate_content.side_effect = [
        Mock(text="malformed"), Mock(text='{"segments":[]}'), RuntimeError("504 DEADLINE_EXCEEDED")
    ]
    url = "https://youtu.be/8hly31xKli0"
    with patch.object(video, "get_gemini_client", return_value=client), \
         patch.object(video, "extract_and_log_token_usage"):
        video.analyze_youtube_video_with_gemini(url, "02:00", "05:00")
        with pytest.raises(video.GeminiVideoUnavailableError):
            video.analyze_youtube_video_with_gemini(url, end_time="33:14")
    assert client.models.generate_content.call_count == 3
    usage = model_usage.report()["gemini_video"]
    assert usage["calls"] == 1 and usage["used_seconds"] == 180
    assert usage["remaining_seconds"] == 0 and usage["budget_seconds"] == 120


def test_video_usage_resets_on_new_utc_day(isolated_env, monkeypatch):
    monkeypatch.delenv("GEMINI_DAILY_VIDEO_MINUTES", raising=False)
    with patch.object(model_usage, "day_key", return_value="2026-12-31"):
        model_usage.record_video(1994)
        model_usage.record_video(60)
        today = model_usage.report()["gemini_video"]
        assert today["calls"] == 2 and today["used_seconds"] == 2054
        assert today["remaining_seconds"] == 480 * 60 - 2054
    with patch.object(model_usage, "day_key", return_value="2027-01-01"):
        tomorrow = model_usage.report()["gemini_video"]
        assert tomorrow["calls"] == tomorrow["used_seconds"] == 0
        assert tomorrow["remaining_seconds"] == 480 * 60
