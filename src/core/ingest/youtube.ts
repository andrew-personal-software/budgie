// YouTube channels through the YouTube Data API v3. YouTube's robots.txt blocks the channel feeds,
// so this uses the API (key in YOUTUBE_API_KEY). Each fetch costs 2 quota units per channel (10,000 free a day).
// An item's text is the video description.
import { type Adapter, capSeen, FIRST_RUN_LIMIT, type FetchResult, type RawItem, type SourceConfig } from "./base";
import { parseDatetime } from "./extract";
import { type PoliteClient, raiseForStatus } from "./http";

const API = "https://www.googleapis.com/youtube/v3";
const HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com"]);
const SHORT_MAX_SECONDS = 180; // Shorts are up to 3 min; the API has no Shorts flag
const SEEN_CAP = 1000;
const PAGE_SIZE = 50;
const DURATION = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** ISO 8601 duration as the API gives it (`PT1H2M3S`, `P0D`) → seconds. */
export function parseDuration(text: string): number | null {
  const m = DURATION.exec(text ?? "");
  if (!m) return null;
  const [d, h, mi, s] = m.slice(1).map((g) => Number(g ?? 0));
  return ((d * 24 + h) * 60 + mi) * 60 + s;
}

/** The API parameter and value naming the channel behind `url`. A video URL gives ["video", id]. */
export function channelLookup(url: string): [string, string] | null {
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  const segs = u.pathname.split("/").filter(Boolean);
  if (host === "youtu.be") return segs[0] ? ["video", segs[0]] : null;
  if (!HOSTS.has(host) || !segs.length) return null;
  if (segs[0].startsWith("@")) return ["forHandle", segs[0]];
  if (segs[0] === "channel" && segs[1]) return ["id", segs[1]];
  if (segs[0] === "user" && segs[1]) return ["forUsername", segs[1]];
  if (segs[0] === "watch") {
    const v = u.searchParams.get("v");
    return v ? ["video", v] : null;
  }
  return null;
}

function thumbnail(snippet: Json): string | null {
  const thumbs = snippet.thumbnails ?? {};
  for (const size of ["medium", "high", "default"]) if (thumbs[size]) return thumbs[size].url;
  return null;
}

export class YoutubeAdapter implements Adapter {
  name = "youtube";
  constructor(private apiKey: string) {}

  private async get(client: PoliteClient, resource: string, params: Record<string, string | number>): Promise<Json> {
    const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
    // The key goes in a header so it never lands in a logged URL or last_error.
    const r = raiseForStatus(await client.get(`${API}/${resource}?${qs}`, { "X-Goog-Api-Key": this.apiKey }));
    return JSON.parse(r.text);
  }

  async discover(url: string, client: PoliteClient): Promise<SourceConfig | null> {
    const lookup = channelLookup(url);
    if (!lookup) return null;
    if (!this.apiKey) {
      console.warn(`YOUTUBE_API_KEY is not set; cannot subscribe to ${url}`);
      return null;
    }
    let [param, value] = lookup;
    if (param === "video") {
      const videos = (await this.get(client, "videos", { part: "snippet", id: value })).items ?? [];
      if (!videos.length) return null;
      [param, value] = ["id", videos[0].snippet.channelId];
    }
    const channels = (await this.get(client, "channels", { part: "snippet,contentDetails", [param]: value })).items ?? [];
    if (!channels.length) return null;
    const channel = channels[0];
    const uploads = channel.contentDetails.relatedPlaylists.uploads;
    const listed = await this.get(client, "playlistItems", { part: "snippet", playlistId: uploads, maxResults: 3 });
    return {
      adapter: this.name,
      configKey: `youtube:${channel.id}`,
      config: { channel_id: channel.id, uploads_playlist: uploads },
      title: channel.snippet.title,
      siteDomain: "youtube.com",
      previewTitles: (listed.items ?? []).slice(0, 3).map((i: Json) => i.snippet.title),
    };
  }

  async fetch(config: Record<string, unknown>, state: Record<string, unknown>, client: PoliteClient): Promise<FetchResult> {
    if (!this.apiKey) throw new Error("YOUTUBE_API_KEY is not set");
    const firstRun = !Object.keys(state).length;
    const seen = [...((state.seen as string[]) ?? [])];
    const seenSet = new Set(seen);
    const listed = await this.get(client, "playlistItems", { part: "contentDetails", playlistId: config.uploads_playlist as string, maxResults: PAGE_SIZE });
    const fresh = [...new Set<string>((listed.items ?? []).map((i: Json) => i.contentDetails.videoId))].filter((v) => !seenSet.has(v));
    if (!fresh.length) return { items: [], state: { seen } };

    const videos = await this.get(client, "videos", { part: "snippet,contentDetails", id: fresh.join(",") });
    const byId = new Map<string, Json>((videos.items ?? []).map((v: Json) => [v.id, v]));
    const done: string[] = []; // seen for good: kept or skipped
    let keep: RawItem[] = [];
    for (const vid of fresh) {
      const v = byId.get(vid);
      if (!v) {
        done.push(vid); // private or deleted since it was listed
        continue;
      }
      if ((v.snippet.liveBroadcastContent ?? "none") !== "none") continue; // live or upcoming: check again next run
      done.push(vid);
      const seconds = parseDuration(v.contentDetails.duration ?? "");
      if (seconds !== null && seconds <= SHORT_MAX_SECONDS) continue;
      keep.push(this.rawItem(v, seconds));
    }
    if (firstRun) {
      keep = keep.sort((a, b) => (b.publishedAt?.getTime() ?? -Infinity) - (a.publishedAt?.getTime() ?? -Infinity)).slice(0, FIRST_RUN_LIMIT);
    }
    return { items: keep, state: { seen: capSeen([...seen, ...done], SEEN_CAP) } };
  }

  private rawItem(video: Json, seconds: number | null): RawItem {
    const s = video.snippet;
    return {
      url: `https://www.youtube.com/watch?v=${video.id}`,
      title: (s.title ?? "").trim() || video.id,
      author: null, // the channel is the source; repeating it reads "Fireship, Fireship"
      publishedAt: parseDatetime(s.publishedAt),
      text: (s.description ?? "").trim(),
      html: null,
      kind: "video",
      media: { video_id: video.id, duration_seconds: seconds, thumbnail_url: thumbnail(s) },
    };
  }
}
