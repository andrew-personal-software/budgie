import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PoliteClient } from "./http";

// Test helper: a URL → response router behind PoliteClient. Unknown URLs are 404.
export type Route = string | Uint8Array | { status: number; body?: string | Uint8Array; headers?: Record<string, string> } | ((h: Headers) => Route);

export const fixture = (name: string) => new Uint8Array(readFileSync(join(__dirname, "../../../tests/fixtures", name)));
export const redirect = (to: string): Route => ({ status: 301, headers: { location: to } });

export class FakeWeb {
  requests: { url: string; headers: Headers }[] = [];
  constructor(public routes: Record<string, Route> = {}) {}

  private respond(url: string, headers: Headers, hops = 0): Response {
    this.requests.push({ url, headers });
    let r: Route | undefined = this.routes[url];
    while (typeof r === "function") r = r(headers);
    if (r === undefined) r = { status: 404, body: "not found" };
    const route = typeof r === "string" || r instanceof Uint8Array ? { status: 200, body: r } : r;
    const loc = route.headers?.location;
    if (route.status >= 300 && route.status < 400 && loc && hops < 5) return this.respond(new URL(loc, url).href, headers, hops + 1);
    const body = route.status === 304 ? null : (route.body ?? "");
    const resp = new Response(body as BodyInit | null, { status: route.status, headers: route.headers });
    Object.defineProperty(resp, "url", { value: url });
    return resp;
  }

  urls(): string[] {
    return this.requests.map((r) => r.url).filter((u) => !u.endsWith("/robots.txt"));
  }

  client(): PoliteClient {
    return new PoliteClient({
      fetch: (async (input: string | URL | Request, init?: RequestInit) => this.respond(String(input), new Headers(init?.headers))) as typeof fetch,
      sleep: async () => {},
    });
  }
}

/** entries: id, title, link, date (RFC 822), optional body. */
export function rss(entries: { id: string; title: string; link: string; date: string; body?: string }[], title = "Gen Feed"): string {
  const items = entries.map((e) =>
    `<item><title>${e.title}</title><link>${e.link}</link><guid>${e.id}</guid><pubDate>${e.date}</pubDate><description>${e.body ?? "short"}</description></item>`).join("");
  return `<?xml version="1.0"?><rss version="2.0"><channel><title>${title}</title><link>https://gen.example.com/</link><description>d</description>${items}</channel></rss>`;
}

/** A podcast feed with one audio episode. */
export const episodeFeed = `<?xml version="1.0"?><rss version="2.0"><channel><title>The Daily</title><link>https://daily.example.com/</link>
<item><title>Ep 1</title><link>https://daily.example.com/1</link><guid>ep1</guid><pubDate>Thu, 01 Oct 2026 10:00:00 GMT</pubDate>
<description>Notes.</description><enclosure url="https://cdn.example.com/1.mp3" type="audio/mpeg"/></item></channel></rss>`;
