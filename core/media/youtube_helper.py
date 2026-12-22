"""YouTube URL normalization, SSRF-safe validation, playlist discovery, and authorized transcript fetching."""

from __future__ import annotations

import json
import logging
import os
import re
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from typing import Any, Dict, List, Optional
from urllib.parse import parse_qs, urlparse

import requests
from youtube_transcript_api import YouTubeTranscriptApi

from core.config import get_settings

logger = logging.getLogger("notesgen.youtube")

ALLOWED_YOUTUBE_HOSTS = {
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtu.be",
    "www.youtu.be",
    "youtube-nocookie.com",
    "www.youtube-nocookie.com",
}

_VIDEO_ID_RE = re.compile(r"^[0-9A-Za-z_-]{11}$")
_PLAYLIST_ID_RE = re.compile(r"^[0-9A-Za-z_-]{10,64}$")


@dataclass(frozen=True)
class NormalizedYouTubeURL:
    video_id: Optional[str]
    playlist_id: Optional[str]
    canonical_url: str
    kind: str  # "video" | "playlist"


def extract_youtube_video_id(url: str) -> Optional[str]:
    """Extract and validate an 11-character YouTube video ID from official URL formats."""
    if not url or not isinstance(url, str):
        return None
    raw = url.strip()
    if not raw:
        return None
    if _VIDEO_ID_RE.match(raw):
        return raw

    try:
        parsed = urlparse(raw)
    except Exception:
        return None

    if parsed.scheme not in {"http", "https"}:
        return None

    host = (parsed.hostname or "").lower()
    if host not in ALLOWED_YOUTUBE_HOSTS:
        return None

    if "youtu.be" in host:
        candidate = parsed.path.lstrip("/").split("/")[0]
        return candidate if _VIDEO_ID_RE.match(candidate) else None

    qs = parse_qs(parsed.query)
    if "v" in qs and qs["v"]:
        candidate = qs["v"][0]
        if _VIDEO_ID_RE.match(candidate):
            return candidate

    segments = [seg for seg in parsed.path.split("/") if seg]
    if len(segments) >= 2 and segments[0] in {"shorts", "live", "embed", "v"}:
        candidate = segments[1]
        if _VIDEO_ID_RE.match(candidate):
            return candidate

    return None


def extract_playlist_id(url: str) -> Optional[str]:
    """Extract a YouTube playlist ID from a validated YouTube URL."""
    if not url or not isinstance(url, str):
        return None
    try:
        parsed = urlparse(url.strip())
    except Exception:
        return None
    if parsed.scheme not in {"http", "https"}:
        return None
    host = (parsed.hostname or "").lower()
    if host not in ALLOWED_YOUTUBE_HOSTS:
        return None
    qs = parse_qs(parsed.query)
    list_vals = qs.get("list", [])
    if list_vals and _PLAYLIST_ID_RE.match(list_vals[0]):
        return list_vals[0]
    return None


def normalize_youtube_url(url: str) -> NormalizedYouTubeURL:
    """Validate and normalize a YouTube video or playlist URL; rejects non-YouTube URLs (SSRF safe)."""
    if not url or not isinstance(url, str):
        raise ValueError("Please provide a valid YouTube URL.")
    raw = url.strip()
    parsed = urlparse(raw)
    if parsed.scheme not in {"http", "https"}:
        raise ValueError("URL must start with https:// or http://.")
    host = (parsed.hostname or "").lower()
    if host not in ALLOWED_YOUTUBE_HOSTS:
        raise ValueError("Only official YouTube URLs (youtube.com or youtu.be) are supported.")

    video_id = extract_youtube_video_id(raw)
    playlist_id = extract_playlist_id(raw)

    if video_id:
        return NormalizedYouTubeURL(
            video_id=video_id,
            playlist_id=playlist_id,
            canonical_url=f"https://www.youtube.com/watch?v={video_id}",
            kind="video",
        )
    if playlist_id:
        return NormalizedYouTubeURL(
            video_id=None,
            playlist_id=playlist_id,
            canonical_url=f"https://www.youtube.com/playlist?list={playlist_id}",
            kind="playlist",
        )
    raise ValueError("Could not find a valid YouTube video or playlist ID in the provided URL.")


def video_duration(video_id: str) -> Optional[int]:
    """Use matching video metadata only, never an LLM estimate."""
    key = get_settings().youtube_data_api_key
    if key:
        try:
            data = requests.get("https://www.googleapis.com/youtube/v3/videos", timeout=6,
                                params={"part": "contentDetails", "id": video_id, "key": key}).json()
            for item in data.get("items", []):
                if item["id"] == video_id:
                    seconds = _parse_iso8601_duration(item["contentDetails"]["duration"])
                    if seconds:
                        return seconds
        except (requests.RequestException, ValueError, KeyError, TypeError):
            pass
    try:
        page = requests.get("https://www.youtube.com/watch", params={"v": video_id}, timeout=7)
        for match in re.finditer(r'"videoDetails"\s*:\s*', page.text):
            details, _ = json.JSONDecoder().raw_decode(page.text, match.end())
            if details.get("videoId") == video_id and not details.get("isLive"):
                seconds = int(details.get("lengthSeconds") or 0)
                if seconds > 0:
                    return seconds
    except (requests.RequestException, ValueError, TypeError, AttributeError):
        pass
    return None


def fetch_video_oembed_metadata(canonical_url: str) -> Dict[str, Any]:
    """Fetch public single-video metadata via YouTube's official unauthenticated oEmbed endpoint."""
    video_id = extract_youtube_video_id(canonical_url)
    duration = video_duration(video_id) if video_id else None
    try:
        resp = requests.get(
            "https://www.youtube.com/oembed",
            params={"url": canonical_url, "format": "json"},
            timeout=8,
        )
        if resp.status_code == 200:
            data = resp.json()
            return {
                "title": data.get("title"),
                "channel": data.get("author_name"),
                "duration_seconds": duration,
                "thumbnail_url": data.get("thumbnail_url"),
                "public": True,
            }
        if resp.status_code in {401, 403, 404}:
            return {"public": False, "status_code": resp.status_code}
    except Exception:
        pass
    return {"duration_seconds": duration} if duration else {}


def _parse_iso8601_duration(duration_str: str) -> Optional[int]:
    match = re.match(r"^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$", duration_str or "")
    if not match:
        return None
    h, m, s = (int(g) if g else 0 for g in match.groups())
    return h * 3600 + m * 60 + s


def discover_playlist_videos(playlist_url: str, max_items: int = 50) -> Dict[str, Any]:
    """Discover lectures in a public YouTube playlist using official APIs / public playlist RSS feed."""
    norm = normalize_youtube_url(playlist_url)
    if not norm.playlist_id:
        raise ValueError("Please provide a valid YouTube playlist URL containing a ?list= parameter.")

    playlist_id = norm.playlist_id
    settings = get_settings()

    # 1. Official YouTube Data API v3 (provides titles + exact durations when YOUTUBE_DATA_API_KEY is set)
    if settings.youtube_data_api_key:
        items: List[Dict[str, Any]] = []
        page_token: Optional[str] = None
        playlist_title = f"YouTube Playlist ({playlist_id})"

        while len(items) < max_items:
            params: Dict[str, Any] = {
                "part": "snippet,contentDetails",
                "playlistId": playlist_id,
                "maxResults": min(50, max_items - len(items)),
                "key": settings.youtube_data_api_key,
            }
            if page_token:
                params["pageToken"] = page_token
            resp = requests.get(
                "https://www.googleapis.com/youtube/v3/playlistItems",
                params=params,
                timeout=12,
            )
            if resp.status_code != 200:
                break
            data = resp.json()
            for entry in data.get("items", []):
                snippet = entry.get("snippet") or {}
                vid = (entry.get("contentDetails") or {}).get("videoId") or (
                    (snippet.get("resourceId") or {}).get("videoId")
                )
                title = snippet.get("title") or "Untitled Lecture"
                if not vid or title in {"Private video", "Deleted video"}:
                    continue
                items.append(
                    {
                        "video_id": vid,
                        "url": f"https://www.youtube.com/watch?v={vid}",
                        "title": title,
                        "channel": snippet.get("videoOwnerChannelTitle") or snippet.get("channelTitle"),
                        "position": snippet.get("position", len(items)),
                        "duration_seconds": None,
                    }
                )
            page_token = data.get("nextPageToken")
            if not page_token:
                break

        # Enrich durations via videos.list
        if items:
            ids_str = ",".join(item["video_id"] for item in items[:50])
            vresp = requests.get(
                "https://www.googleapis.com/youtube/v3/videos",
                params={"part": "contentDetails", "id": ids_str, "key": settings.youtube_data_api_key},
                timeout=12,
            )
            if vresp.status_code == 200:
                durations = {}
                for v in vresp.json().get("items", []):
                    dur = _parse_iso8601_duration((v.get("contentDetails") or {}).get("duration", ""))
                    if dur is not None:
                        durations[v["id"]] = dur
                for item in items:
                    item["duration_seconds"] = durations.get(item["video_id"])

            return {
                "playlist_id": playlist_id,
                "title": playlist_title,
                "source": "youtube_data_api_v3",
                "videos": items,
            }

    # 2. Official public YouTube Atom RSS feed fallback (returns up to 15 recent/indexed playlist entries without scraping)
    feed_resp = requests.get(
        "https://www.youtube.com/feeds/videos.xml",
        params={"playlist_id": playlist_id},
        timeout=12,
    )
    if feed_resp.status_code != 200:
        raise ValueError(
            "Could not load this playlist. Ensure the playlist is public (not private/unlisted), "
            "or paste an individual lecture URL."
        )

    if len(feed_resp.content) > 2 * 1024 * 1024:
        raise ValueError("Playlist feed response exceeded the allowed size limit.")
    root = ET.fromstring(feed_resp.text)
    ns = {
        "atom": "http://www.w3.org/2005/Atom",
        "yt": "http://www.youtube.com/xml/schemas/2015",
    }
    title_el = root.find("atom:title", ns)
    playlist_title = title_el.text.strip() if title_el is not None and title_el.text else f"Playlist {playlist_id}"

    videos: List[Dict[str, Any]] = []
    for idx, entry in enumerate(root.findall("atom:entry", ns)[:max_items]):
        vid_el = entry.find("yt:videoId", ns)
        vtitle_el = entry.find("atom:title", ns)
        author_el = entry.find("atom:author/atom:name", ns)
        if vid_el is None or not vid_el.text:
            continue
        vid = vid_el.text.strip()
        videos.append(
            {
                "video_id": vid,
                "url": f"https://www.youtube.com/watch?v={vid}",
                "title": vtitle_el.text.strip() if vtitle_el is not None and vtitle_el.text else f"Lecture {idx + 1}",
                "channel": author_el.text.strip() if author_el is not None and author_el.text else None,
                "position": idx,
                "duration_seconds": None,
            }
        )

    if not videos:
        raise ValueError("No public videos were found in this playlist.")

    return {
        "playlist_id": playlist_id,
        "title": playlist_title,
        "source": "youtube_public_feed",
        "videos": videos,
    }


def get_proxy_config():
    proxy_url = (
        os.getenv("YOUTUBE_PROXY")
        or os.getenv("PROXY_URL")
        or os.getenv("HTTPS_PROXY")
        or os.getenv("HTTP_PROXY")
    )
    if proxy_url:
        try:
            from youtube_transcript_api.proxies import GenericProxyConfig

            clean_proxy = proxy_url.strip()
            if not clean_proxy.startswith(("http://", "https://")):
                clean_proxy = f"http://{clean_proxy}"
            return GenericProxyConfig(http_url=clean_proxy, https_url=clean_proxy)
        except Exception:
            return None
    return None


def fetch_raw_transcript(video_id: str, proxy_config=None):
    """Fetch authorized YouTube captions with language and auto-generated fallback."""
    api = YouTubeTranscriptApi(proxy_config=proxy_config) if proxy_config else YouTubeTranscriptApi()

    for langs in (["en", "en-US", "en-GB", "hi", "hi-Latn"], None):
        try:
            obj = api.fetch(video_id, languages=langs) if langs else api.fetch(video_id)
            if obj:
                return obj.to_raw_data()
        except Exception:
            pass

    try:
        transcript_list = api.list(video_id)
        for lang in ["en", "hi"]:
            try:
                t = transcript_list.find_manually_created_transcript([lang])
                if t:
                    return t.fetch().to_raw_data()
            except Exception:
                pass
        for lang in ["en", "hi"]:
            try:
                t = transcript_list.find_generated_transcript([lang])
                if t:
                    return t.fetch().to_raw_data()
            except Exception:
                pass
        for t in transcript_list:
            try:
                return t.fetch().to_raw_data()
            except Exception:
                pass
    except Exception as exc:
        logger.info("Caption listing failed: %s", type(exc).__name__)

    if hasattr(YouTubeTranscriptApi, "get_transcript"):
        for langs in (["en", "hi"], None):
            try:
                return (
                    YouTubeTranscriptApi.get_transcript(video_id, languages=langs)
                    if langs
                    else YouTubeTranscriptApi.get_transcript(video_id)
                )
            except Exception:
                pass
    return None


def get_youtube_transcript_with_timestamps(url: str) -> Optional[str]:
    """Fetch official or auto-generated YouTube subtitles formatted with [MM:SS] timestamps."""
    video_id = extract_youtube_video_id(url)
    if not video_id:
        return None

    proxy_config = get_proxy_config()
    try:
        transcript_data = fetch_raw_transcript(video_id, proxy_config=proxy_config)
    except Exception as exc:
        logger.info("Caption retrieval failed: %s", type(exc).__name__)
        transcript_data = None

    if not transcript_data:
        return None

    try:
        formatted = []
        for entry in transcript_data:
            start_seconds = int(entry["start"])
            minutes, seconds = divmod(start_seconds, 60)
            formatted.append(f"[{minutes:02d}:{seconds:02d}] {entry['text']}")
        return "\n".join(formatted)
    except Exception:
        return None


def parse_time_str_to_seconds(time_str: Optional[str]) -> int:
    """Parse 'MM:SS', 'HH:MM:SS', or integer seconds into seconds."""
    if not time_str:
        return 0
    clean = time_str.strip().strip("[]()")
    parts = clean.split(":")
    try:
        if len(parts) == 1:
            return max(0, int(float(parts[0])))
        if len(parts) == 2:
            return max(0, int(parts[0]) * 60 + int(parts[1]))
        if len(parts) == 3:
            return max(0, int(parts[0]) * 3600 + int(parts[1]) * 60 + int(parts[2]))
    except ValueError:
        return 0
    return 0


def filter_transcript_by_timeline(
    transcript: str,
    start_time: Optional[str] = None,
    end_time: Optional[str] = None,
) -> str:
    """Filter transcript lines to only those falling between start_time and end_time."""
    if not start_time and not end_time:
        return transcript

    start_sec = parse_time_str_to_seconds(start_time) if start_time else 0
    end_sec = parse_time_str_to_seconds(end_time) if end_time else float("inf")
    if end_sec <= start_sec:
        end_sec = float("inf")

    lines = transcript.splitlines()
    filtered_lines: List[str] = []
    timestamp_pattern = re.compile(r"^\[(?:(\d+):)?(\d+):(\d+)\]")

    for line in lines:
        match = timestamp_pattern.match(line.strip())
        if match:
            h, m, s = match.groups()
            line_sec = (int(h) * 3600 if h else 0) + int(m) * 60 + int(s)
            if start_sec <= line_sec <= end_sec:
                filtered_lines.append(line)
        elif filtered_lines:
            filtered_lines.append(line)

    return "\n".join(filtered_lines)
