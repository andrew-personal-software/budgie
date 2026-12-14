import { expect, test } from "vitest";
import { PoliteClient } from "./http";
import { channelLookup, parseDuration, YoutubeAdapter } from "./youtube";

const CHANNEL = "UCabc123";
const UPLOADS = "UUabc123";
const KEY = "test-key";
const CONFIG = { channel_id: CHANNEL, uploads_playlist: UPLOADS };

const video = (id: string, o: { seconds?: number; live?: string; published?: string } = {}) => {
  const seconds = o.seconds ?? 900;
  return {
    id,
    snippet: {
      title: `Video ${id}`, description: `About ${id}. `.repeat(5), publishedAt: o.published ?? "2026-10-26T12:00:00Z",
      liveBroadcastContent: o.live ?? "none", channelId: CHANNEL,
      thumbnails: { default: { url: `https://i.ytimg.com/vi/${id}/default.jpg` }, medium: { url: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` } },
    },
    contentDetails: { duration: seconds ? `PT${Math.floor(seconds / 60)}M${seconds % 60}S` : "P0D" },
  };
};

/** Answers the three YouTube Data API calls the adapter makes. */
function fakeApi(videos: ReturnType<typeof video>[]) {
  const urls: string[] = [];
  const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(input));
    if (u.pathname === "/robots.txt") return new Response("", { status: 404 });
    urls.push(u.href);
    if (new Headers(init?.headers).get("x-goog-api-key") !== KEY) return json({ error: "bad key" }, 403);
    const q = u.searchParams;
    const path = u.pathname.replace("/youtube/v3/", "");
    if (path === "channels") {
      const id = q.get("id") ?? (q.get("forHandle") === "@techtalks" || q.get("forUsername") === "oldname" ? CHANNEL : null);
      return json({ items: id === CHANNEL ? [{ id: CHANNEL, snippet: { title: "Tech Talks" }, contentDetails: { relatedPlaylists: { uploads: UPLOADS } } }] : [] });
    }
    if (path === "playlistItems") return json({ items: videos.map((v) => ({ snippet: { title: v.snippet.title }, contentDetails: { videoId: v.id } })) });
    if (path === "videos") return json({ items: videos.filter((v) => q.get("id")!.split(",").includes(v.id)) });
    return json({}, 404);
  }) as typeof globalThis.fetch;
  return { urls, client: new PoliteClient({ fetch, sleep: async () => {} }) };
}

test("durations and channel URLs", () => {
  expect(["PT15M3S", "PT1H2M", "PT45S", "P1DT1S", "P0D", "junk"].map(parseDuration)).toEqual([903, 3720, 45, 86401, 0, null]);
  expect(channelLookup("https://www.youtube.com/@techtalks")).toEqual(["forHandle", "@techtalks"]);
  expect(channelLookup("https://youtube.com/@techtalks/videos")).toEqual(["forHandle", "@techtalks"]);
  expect(channelLookup("https://m.youtube.com/channel/UCabc123")).toEqual(["id", "UCabc123"]);
  expect(channelLookup("https://www.youtube.com/user/oldname")).toEqual(["forUsername", "oldname"]);
  expect(channelLookup("https://www.youtube.com/watch?v=vid1&t=30")).toEqual(["video", "vid1"]);
  expect(channelLookup("https://youtu.be/vid1?si=x")).toEqual(["video", "vid1"]);
  expect(channelLookup("https://www.youtube.com/c/legacy")).toBeNull();
  expect(channelLookup("https://example.com/@techtalks")).toBeNull();
});

test("discover by handle or video; nothing without a key or for other sites", async () => {
  const api = fakeApi([video("vid1"), video("vid2")]);
  expect(await new YoutubeAdapter(KEY).discover("https://www.youtube.com/@techtalks", api.client)).toEqual({
    adapter: "youtube", configKey: `youtube:${CHANNEL}`, config: CONFIG, title: "Tech Talks", siteDomain: "youtube.com", previewTitles: ["Video vid1", "Video vid2"],
  });
  expect((await new YoutubeAdapter(KEY).discover("https://youtu.be/vid1", api.client))?.config.channel_id).toBe(CHANNEL);
  const quiet = fakeApi([video("vid1")]);
  expect(await new YoutubeAdapter(KEY).discover("https://blog.example.com/", quiet.client)).toBeNull();
  expect(await new YoutubeAdapter("").discover("https://www.youtube.com/@techtalks", quiet.client)).toBeNull();
  expect(quiet.urls).toEqual([]);
  expect(await new YoutubeAdapter(KEY).discover("https://www.youtube.com/@nobody", quiet.client)).toBeNull();
});

test("fetch builds video items, with the key only in a header", async () => {
  const api = fakeApi([video("vid1", { seconds: 903 })]);
  const result = await new YoutubeAdapter(KEY).fetch(CONFIG, {}, api.client);
  expect(result.items).toEqual([{
    url: "https://www.youtube.com/watch?v=vid1", title: "Video vid1", author: null, publishedAt: new Date("2026-10-26T12:00:00Z"),
    text: "About vid1. About vid1. About vid1. About vid1. About vid1.", html: null, kind: "video",
    media: { video_id: "vid1", duration_seconds: 903, thumbnail_url: "https://i.ytimg.com/vi/vid1/mqdefault.jpg" },
  }]);
  expect(result.state).toEqual({ seen: ["vid1"] });
  expect(api.urls.every((u) => !u.includes(KEY))).toBe(true);
  await expect(new YoutubeAdapter("").fetch(CONFIG, {}, api.client)).rejects.toThrow(/YOUTUBE_API_KEY/);
});

test("fetch skips Shorts and waits for live videos; first run takes the newest 5; only new videos", async () => {
  const a = new YoutubeAdapter(KEY);
  const mixed = fakeApi([video("long"), video("short", { seconds: 58 }), video("edge", { seconds: 180 }), video("live", { seconds: 0, live: "live" }), video("soon", { seconds: 0, live: "upcoming" })]);
  const r1 = await a.fetch(CONFIG, { seen: [] }, mixed.client);
  expect(r1.items.map((i) => i.media?.video_id)).toEqual(["long"]);
  expect(r1.state.seen).toEqual(["long", "short", "edge"]);
  const many = fakeApi(Array.from({ length: 8 }, (_, i) => video(`v${i}`, { published: `2026-10-${10 + i}T00:00:00Z` })));
  const r2 = await a.fetch(CONFIG, {}, many.client);
  expect(r2.items.map((i) => i.media?.video_id)).toEqual(["v7", "v6", "v5", "v4", "v3"]);
  const two = fakeApi([video("new"), video("old")]);
  const r3 = await a.fetch(CONFIG, { seen: ["old"] }, two.client);
  expect(r3.items.map((i) => i.media?.video_id)).toEqual(["new"]);
  expect(r3.state.seen).toEqual(["old", "new"]);
  const none = fakeApi([video("old")]);
  expect(await a.fetch(CONFIG, { seen: ["old"] }, none.client)).toEqual({ items: [], state: { seen: ["old"] } });
  expect(none.urls.map((u) => new URL(u).pathname)).toEqual(["/youtube/v3/playlistItems"]);
});
