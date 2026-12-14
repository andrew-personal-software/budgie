import { expect, test } from "vitest";
import { decode, FetchError, fetchReason, PoliteClient, RobotsDisallowed } from "./http";
import { parseFeed } from "./rss";

const latin1 = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));

test("bodies decode by the header charset, then the document's own declaration", () => {
  expect(decode(latin1("caf\xe9"), "text/html; charset=windows-1252")).toBe("café");
  expect(decode(latin1('<html><head><meta charset="iso-8859-1"></head>caf\xe9'), "text/html")).toContain("café");
  expect(decode(latin1('<meta http-equiv="Content-Type" content="text/html; charset=windows-1252">caf\xe9'), null)).toContain("café");
  expect(decode(new TextEncoder().encode("café"), null)).toBe("café");
  expect(decode(new TextEncoder().encode("café"), "text/html; charset=bogus")).toBe("café");
});

test("feeds honor their XML encoding", () => {
  const xml = latin1('<?xml version="1.0" encoding="ISO-8859-1"?><rss version="2.0"><channel><title>Caf\xe9</title><item><title>\xc9t\xe9</title><link>https://a.dev/1</link></item></channel></rss>');
  const feed = parseFeed(xml);
  expect(feed?.title).toBe("Café");
  expect(feed?.entries[0].title).toBe("Été");
});

test("concurrent gets: one request at a time per host, hosts in parallel", async () => {
  const inflight = new Map<string, number>();
  const peak = new Map<string, number>();
  let peakAll = 0;
  const fetch = (async (input: string | URL | Request) => {
    const u = new URL(String(input));
    if (u.pathname === "/robots.txt") return new Response("", { status: 404 });
    inflight.set(u.host, (inflight.get(u.host) ?? 0) + 1);
    peak.set(u.host, Math.max(peak.get(u.host) ?? 0, inflight.get(u.host)!));
    peakAll = Math.max(peakAll, [...inflight.values()].reduce((a, b) => a + b, 0));
    await new Promise((r) => setTimeout(r, 15));
    inflight.set(u.host, inflight.get(u.host)! - 1);
    return new Response("ok");
  }) as typeof globalThis.fetch;
  const client = new PoliteClient({ fetch, sleep: async () => {} });
  const urls = ["https://a.dev/1", "https://a.dev/2", "https://a.dev/3", "https://b.dev/1", "https://b.dev/2"];
  await Promise.all(urls.map((u) => client.get(u)));
  expect(peak.get("a.dev")).toBe(1);
  expect(peak.get("b.dev")).toBe(1);
  expect(peakAll).toBe(2);
});

test("fetchReason: a short why for the sources page", () => {
  expect(fetchReason(new FetchError("x", 404))).toBe("HTTP 404");
  expect(fetchReason(new RobotsDisallowed("x"))).toBe("blocked by robots.txt");
  expect(fetchReason(new FetchError("https://a.dev: timeout"))).toBe("network error");
});
