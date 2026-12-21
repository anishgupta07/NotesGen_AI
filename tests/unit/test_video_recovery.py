from unittest.mock import Mock, patch

import pytest

from core.ai import gemini_video as video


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
