"""YouTube channels through the YouTube Data API v3.

YouTube's robots.txt disallows `/feeds/videos.xml` and the transcript endpoints, so
this uses the official API (key in `YOUTUBE_API_KEY`). Each fetch costs 2 quota units
per channel; the free quota is 10,000 a day. An item's text is the video description.
"""
import logging
import re
from datetime import UTC, datetime
from urllib.parse import parse_qs, urlencode, urlsplit

from newsletter.http import PoliteClient
from newsletter.ingest.base import FIRST_RUN_LIMIT, FetchResult, RawItem, SourceConfig
from newsletter.ingest.extract import parse_datetime

log = logging.getLogger(__name__)

API = "https://www.googleapis.com/youtube/v3"
HOSTS = {"youtube.com", "www.youtube.com", "m.youtube.com"}
SHORT_MAX_SECONDS = 180  # Shorts are up to 3 min; the API has no Shorts flag.
SEEN_CAP = 1000
PAGE_SIZE = 50
DURATION = re.compile(r"^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$")


def parse_duration(text: str) -> int | None:
    """ISO 8601 duration as the API gives it (`PT1H2M3S`, `P0D`) → seconds."""
    m = DURATION.match(text or "")
    if not m:
        return None
    d, h, mi, s = (int(g or 0) for g in m.groups())
    return ((d * 24 + h) * 60 + mi) * 60 + s


def channel_lookup(url: str) -> tuple[str, str] | None:
    """(API parameter, value) that names the channel behind `url`, or None if it is not one.
    A video URL gives ("video", id): its channel is looked up from the video."""
    parts = urlsplit(url.strip())
    host = (parts.hostname or "").lower()
    segs = [s for s in parts.path.split("/") if s]
    if host == "youtu.be":
        return ("video", segs[0]) if segs else None
    if host not in HOSTS or not segs:
        return None
    if segs[0].startswith("@"):
        return "forHandle", segs[0]
    if segs[0] == "channel" and len(segs) > 1:
        return "id", segs[1]
    if segs[0] == "user" and len(segs) > 1:
        return "forUsername", segs[1]
    if segs[0] == "watch":
        vid = parse_qs(parts.query).get("v")
        return ("video", vid[0]) if vid else None
    return None


def _thumbnail(snippet: dict) -> str | None:
    thumbs = snippet.get("thumbnails") or {}
    for size in ("medium", "high", "default"):
        if size in thumbs:
            return thumbs[size]["url"]
    return None


class YoutubeAdapter:
    name = "youtube"

    def __init__(self, api_key: str):
        self.api_key = api_key

    def _get(self, client: PoliteClient, resource: str, **params) -> dict:
        # The key goes in a header so it never lands in a logged URL or `last_error`.
        resp = client.get(f"{API}/{resource}?{urlencode(params)}", headers={"X-Goog-Api-Key": self.api_key})
        resp.raise_for_status()
        return resp.json()

    # --- discover -----------------------------------------------------------

    def discover(self, url: str, client: PoliteClient) -> SourceConfig | None:
        lookup = channel_lookup(url)
        if lookup is None:
            return None
        if not self.api_key:
            log.warning("YOUTUBE_API_KEY is not set; cannot subscribe to %s", url)
            return None
        param, value = lookup
        if param == "video":
            videos = self._get(client, "videos", part="snippet", id=value).get("items") or []
            if not videos:
                return None
            param, value = "id", videos[0]["snippet"]["channelId"]
        channels = self._get(client, "channels", part="snippet,contentDetails", **{param: value}).get("items") or []
        if not channels:
            return None
        channel = channels[0]
        uploads = channel["contentDetails"]["relatedPlaylists"]["uploads"]
        listed = self._get(client, "playlistItems", part="snippet", playlistId=uploads, maxResults=3)
        return SourceConfig(
            adapter=self.name,
            config_key=f"youtube:{channel['id']}",
            config={"channel_id": channel["id"], "uploads_playlist": uploads},
            title=channel["snippet"]["title"],
            site_domain="youtube.com",
            preview_titles=[i["snippet"]["title"] for i in listed.get("items", [])[:3]],
        )

    # --- fetch --------------------------------------------------------------

    def fetch(self, config: dict, state: dict, client: PoliteClient) -> FetchResult:
        if not self.api_key:
            raise RuntimeError("YOUTUBE_API_KEY is not set")
        first_run = not state
        seen = list(state.get("seen", []))
        seen_set = set(seen)
        listed = self._get(client, "playlistItems", part="contentDetails",
                           playlistId=config["uploads_playlist"], maxResults=PAGE_SIZE)
        fresh = [i["contentDetails"]["videoId"] for i in listed.get("items", [])]
        fresh = [v for v in dict.fromkeys(fresh) if v not in seen_set]
        if not fresh:
            return FetchResult(items=[], state={"seen": seen})

        videos = self._get(client, "videos", part="snippet,contentDetails", id=",".join(fresh))
        by_id = {v["id"]: v for v in videos.get("items", [])}
        done: list[str] = []  # seen for good: kept or skipped
        keep: list[RawItem] = []
        for vid in fresh:
            v = by_id.get(vid)
            if v is None:  # private or deleted since it was listed
                done.append(vid)
                continue
            if v["snippet"].get("liveBroadcastContent", "none") != "none":
                continue  # live or upcoming: check again next run
            done.append(vid)
            seconds = parse_duration(v["contentDetails"].get("duration", ""))
            if seconds is not None and seconds <= SHORT_MAX_SECONDS:
                continue
            keep.append(self._raw_item(v, seconds))

        if first_run:
            keep.sort(key=lambda i: i.published_at or datetime.min.replace(tzinfo=UTC), reverse=True)
            keep = keep[:FIRST_RUN_LIMIT]
        return FetchResult(items=keep, state={"seen": list(dict.fromkeys(seen + done))[-SEEN_CAP:]})

    @staticmethod
    def _raw_item(video: dict, seconds: int | None) -> RawItem:
        snippet = video["snippet"]
        return RawItem(
            url=f"https://www.youtube.com/watch?v={video['id']}",
            title=snippet.get("title", "").strip() or video["id"],
            author=None,  # the channel is the source; repeating it reads "Fireship, Fireship"
            published_at=parse_datetime(snippet.get("publishedAt")),
            text=snippet.get("description", "").strip(),
            kind="video",
            media={"video_id": video["id"], "duration_seconds": seconds, "thumbnail_url": _thumbnail(snippet)},
        )
