from datetime import UTC, datetime

import httpx
import pytest

from newsletter.http import PoliteClient
from newsletter.ingest.base import default_adapters
from newsletter.ingest.youtube import YoutubeAdapter, channel_lookup, parse_duration

CHANNEL = "UCabc123"
UPLOADS = "UUabc123"
KEY = "test-key"


def video(vid, seconds=900, live="none", title=None, published="2026-10-26T12:00:00Z"):
    m, s = divmod(seconds, 60)
    return {
        "id": vid,
        "snippet": {
            "title": title or f"Video {vid}",
            "description": f"About {vid}. " * 5,
            "channelTitle": "Tech Talks",
            "publishedAt": published,
            "liveBroadcastContent": live,
            "thumbnails": {"default": {"url": f"https://i.ytimg.com/vi/{vid}/default.jpg"},
                           "medium": {"url": f"https://i.ytimg.com/vi/{vid}/mqdefault.jpg"}},
        },
        "contentDetails": {"duration": f"PT{m}M{s}S" if seconds else "P0D"},
    }


class FakeApi:
    """Answers the three YouTube Data API calls the adapter makes."""

    def __init__(self, videos: list[dict], handles=None):
        self.videos = {v["id"]: v for v in videos}
        self.order = [v["id"] for v in videos]
        self.handles = handles or {"@techtalks": CHANNEL}
        self.requests: list[httpx.Request] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if request.url.path == "/robots.txt":
            return httpx.Response(404)
        q = request.url.params
        path = request.url.path.removeprefix("/youtube/v3/")
        if request.url.host != "www.googleapis.com":
            return httpx.Response(404)
        if request.headers.get("x-goog-api-key") != KEY:
            return httpx.Response(403, json={"error": "bad key"})
        if path == "channels":
            cid = q.get("id") or self.handles.get(q.get("forHandle", ""))
            if q.get("forUsername") == "oldname":
                cid = CHANNEL
            if cid != CHANNEL:
                return httpx.Response(200, json={"items": []})
            return httpx.Response(200, json={"items": [{
                "id": CHANNEL, "snippet": {"title": "Tech Talks"},
                "contentDetails": {"relatedPlaylists": {"uploads": UPLOADS}}}]})
        if path == "playlistItems":
            assert q["playlistId"] == UPLOADS
            return httpx.Response(200, json={"items": [
                {"snippet": {"title": self.videos[v]["snippet"]["title"]}, "contentDetails": {"videoId": v}}
                for v in self.order]})
        if path == "videos":
            ids = q["id"].split(",")
            return httpx.Response(200, json={"items": [self.videos[i] for i in ids if i in self.videos]})
        return httpx.Response(404)

    def api_paths(self) -> list[str]:
        return [r.url.path for r in self.requests if r.url.path != "/robots.txt"]


def client_for(api: FakeApi) -> PoliteClient:
    return PoliteClient(transport=httpx.MockTransport(api), sleep=lambda s: None)


@pytest.mark.parametrize("text,seconds", [
    ("PT15M3S", 903), ("PT1H2M", 3720), ("PT45S", 45), ("P1DT1S", 86401), ("P0D", 0), ("junk", None),
])
def test_parse_duration(text, seconds):
    assert parse_duration(text) == seconds


@pytest.mark.parametrize("url,expected", [
    ("https://www.youtube.com/@techtalks", ("forHandle", "@techtalks")),
    ("https://youtube.com/@techtalks/videos", ("forHandle", "@techtalks")),
    ("https://m.youtube.com/channel/UCabc123", ("id", "UCabc123")),
    ("https://www.youtube.com/user/oldname", ("forUsername", "oldname")),
    ("https://www.youtube.com/watch?v=vid1&t=30", ("video", "vid1")),
    ("https://youtu.be/vid1?si=x", ("video", "vid1")),
    ("https://www.youtube.com/c/legacy", None),
    ("https://example.com/@techtalks", None),
])
def test_channel_lookup(url, expected):
    assert channel_lookup(url) == expected


def test_discover_by_handle():
    api = FakeApi([video("vid1"), video("vid2")])
    cfg = YoutubeAdapter(KEY).discover("https://www.youtube.com/@techtalks", client_for(api))
    assert cfg.adapter == "youtube"
    assert cfg.config_key == f"youtube:{CHANNEL}"
    assert cfg.config == {"channel_id": CHANNEL, "uploads_playlist": UPLOADS}
    assert cfg.title == "Tech Talks" and cfg.site_domain == "youtube.com"
    assert cfg.preview_titles == ["Video vid1", "Video vid2"]


def test_discover_from_a_video_url():
    api = FakeApi([video("vid1")])
    api.videos["vid1"]["snippet"]["channelId"] = CHANNEL
    cfg = YoutubeAdapter(KEY).discover("https://youtu.be/vid1", client_for(api))
    assert cfg.config["channel_id"] == CHANNEL


def test_discover_ignores_other_sites_without_requests():
    api = FakeApi([])
    assert YoutubeAdapter(KEY).discover("https://blog.example.com/", client_for(api)) is None
    assert api.requests == []


def test_discover_without_key_finds_nothing():
    api = FakeApi([video("vid1")])
    assert YoutubeAdapter("").discover("https://www.youtube.com/@techtalks", client_for(api)) is None
    assert api.requests == []


def test_discover_unknown_handle():
    api = FakeApi([])
    assert YoutubeAdapter(KEY).discover("https://www.youtube.com/@nobody", client_for(api)) is None


CONFIG = {"channel_id": CHANNEL, "uploads_playlist": UPLOADS}


def test_fetch_builds_video_items():
    api = FakeApi([video("vid1", seconds=903)])
    result = YoutubeAdapter(KEY).fetch(CONFIG, {}, client_for(api))
    [item] = result.items
    assert item.url == "https://www.youtube.com/watch?v=vid1"
    assert item.title == "Video vid1"
    assert item.author is None
    assert item.published_at == datetime(2026, 10, 26, 12, tzinfo=UTC)
    assert item.text.startswith("About vid1.")
    assert item.kind == "video"
    assert item.media == {"video_id": "vid1", "duration_seconds": 903,
                          "thumbnail_url": "https://i.ytimg.com/vi/vid1/mqdefault.jpg"}
    assert result.state == {"seen": ["vid1"]}


def test_fetch_skips_shorts_and_waits_for_live_and_upcoming():
    api = FakeApi([video("long"), video("short", seconds=58), video("edge", seconds=180),
                   video("live", seconds=0, live="live"), video("soon", seconds=0, live="upcoming")])
    result = YoutubeAdapter(KEY).fetch(CONFIG, {"seen": []}, client_for(api))
    assert [i.media["video_id"] for i in result.items] == ["long"]
    # Shorts are seen for good; live and upcoming videos are checked again next run.
    assert result.state["seen"] == ["long", "short", "edge"]


def test_fetch_first_run_takes_newest_five():
    videos = [video(f"v{i}", published=f"2026-10-{10 + i:02d}T00:00:00Z") for i in range(8)]
    result = YoutubeAdapter(KEY).fetch(CONFIG, {}, client_for(FakeApi(videos)))
    assert [i.media["video_id"] for i in result.items] == ["v7", "v6", "v5", "v4", "v3"]
    assert set(result.state["seen"]) == {f"v{i}" for i in range(8)}


def test_fetch_only_new_videos():
    api = FakeApi([video("new"), video("old")])
    result = YoutubeAdapter(KEY).fetch(CONFIG, {"seen": ["old"]}, client_for(api))
    assert [i.media["video_id"] for i in result.items] == ["new"]
    assert result.state["seen"] == ["old", "new"]
    assert api.requests[-1].url.params["id"] == "new"


def test_fetch_nothing_new_skips_videos_call():
    api = FakeApi([video("old")])
    result = YoutubeAdapter(KEY).fetch(CONFIG, {"seen": ["old"]}, client_for(api))
    assert result.items == [] and result.state == {"seen": ["old"]}
    assert api.api_paths() == ["/youtube/v3/playlistItems"]


def test_fetch_without_key_fails_loudly():
    with pytest.raises(RuntimeError, match="YOUTUBE_API_KEY"):
        YoutubeAdapter("").fetch(CONFIG, {}, client_for(FakeApi([])))


def test_key_is_sent_in_a_header_not_the_url():
    api = FakeApi([video("vid1")])
    YoutubeAdapter(KEY).fetch(CONFIG, {}, client_for(api))
    assert all(KEY not in str(r.url) for r in api.requests)


def test_default_adapters_try_youtube_first():
    assert default_adapters()[0].name == "youtube"
