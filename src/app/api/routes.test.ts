import { afterAll, beforeAll, expect, test } from "vitest";
import { signEmailLink, signLink, signReaderEmailLink, signReaderLink } from "@/core/auth";
import { testDb } from "@/core/testdb";
import { setAdapters } from "@/server/adapters";
import { setDb } from "@/server/db";

// Discovery knows one blog; everything else has no feed.
setAdapters([{
  name: "rss",
  discover: async (url: string) => url === "https://netflixtechblog.com"
    ? { adapter: "rss", configKey: `rss:${url}/feed`, config: { feed_url: `${url}/feed` }, title: "Netflix", siteDomain: "netflixtechblog.com", previewTitles: ["A"] }
    : null,
  fetch: async () => ({ items: [], state: {} }),
}]);

const feedback = await import("./feedback/route");
const progress = await import("./progress/route");
const lists = await import("./lists/route");
const list = await import("./lists/[list]/route");
const open = await import("../o/[itemId]/route");
const days = await import("./days/[day]/route");
const sources = await import("./sources/route");
const preview = await import("./sources/preview/route");
const email = await import("../e/[token]/route");
const reader = await import("../r/[token]/route");
const readerEmail = await import("../re/[token]/route");
const ingestStale = await import("./sources/ingest/route");
const ingestOne = await import("./sources/[id]/ingest/route");

process.env.BUDGIE_PROXY_SECRET = "p";
process.env.LINK_SIGNING_SECRET = "l";
const JSON_HEADERS = { "content-type": "application/json" };
const SIGNED_IN = { "x-budgie-proxy-secret": "p", "x-authentik-username": "andrew", "x-authentik-groups": "budgie-admin" };
const owner = { ...JSON_HEADERS, ...SIGNED_IN };
const readerUser = { ...JSON_HEADERS, ...SIGNED_IN, "x-authentik-groups": "budgie-user" };
const req = (url: string, headers: Record<string, string>, body?: unknown) =>
  new Request(`http://x${url}`, { method: "POST", headers, body: body === undefined ? undefined : JSON.stringify(body) });

let t: Awaited<ReturnType<typeof testDb>>;
let imp: number;
beforeAll(async () => {
  t = await testDb();
  setDb(t.db);
  await t.db`INSERT INTO items (id, canonical_url, url, title, site_domain, first_seen_at) VALUES (1, 'u', 'https://a.dev/p', 'P', 'a.dev', now())`;
  await t.db`INSERT INTO issues (id, issue_date, built_at, status) VALUES (1, '2026-12-01', now(), 'ok')`;
  [{ id: imp }] = await t.db`INSERT INTO impressions (issue_id, item_id, slot, score) VALUES (1, 1, 1, 0.5) RETURNING id`;
});
afterAll(() => t.drop());

test("feedback: owner, JSON, known impression", async () => {
  expect((await feedback.POST(req("/api/feedback", JSON_HEADERS, { impression_id: imp, value: "up" }))).status).toBe(401);
  expect((await feedback.POST(req("/api/feedback", readerUser, { impression_id: imp, value: "up" }))).status).toBe(401);
  expect((await feedback.POST(req("/api/feedback", SIGNED_IN, { impression_id: imp, value: "up" }))).status).toBe(415);
  expect((await feedback.POST(req("/api/feedback", owner, { impression_id: imp, value: "sideways" }))).status).toBe(422);
  expect((await feedback.POST(req("/api/feedback", owner, { impression_id: 999, value: "up" }))).status).toBe(404);
  const ok = await feedback.POST(req("/api/feedback", owner, { impression_id: imp, value: "up" }));
  expect(await ok.json()).toEqual({ value: "up" });
});

test("share sheet: an Authentik app password signs in like the browser; 201 or 422 with a message", async () => {
  const made = await sources.POST(req("/api/sources", owner, { url: "https://netflixtechblog.com" }));
  expect(made.status).toBe(201);
  expect(await made.json()).toMatchObject({ title: "Netflix", message: "Subscribed to Netflix" });
  const none = await sources.POST(req("/api/sources", owner, { url: "https://nofeed.dev" }));
  expect(none.status).toBe(422);
  expect(await none.json()).toEqual({ message: "No feed found" });
  const p = await preview.POST(req("/api/sources/preview", owner, { url: "https://nofeed.dev" }));
  expect(await p.json()).toEqual({ found: false, message: "No feed found" });
  const found = await preview.POST(req("/api/sources/preview", owner, { url: "https://netflixtechblog.com" }));
  expect(await found.json()).toEqual({ found: true, adapter: "rss", title: "Netflix", site_domain: "netflixtechblog.com", preview_titles: ["A"] });
});

test("days: a bad or unknown day is 404", async () => {
  const get = (day: string) => days.GET(new Request("http://x"), { params: Promise.resolve({ day }) });
  for (const d of ["2026-02-30", "nope", "2026-01-01"]) expect((await get(d)).status).toBe(404);
});

test("progress: any signed-in user, JSON, known item; saved under their name", async () => {
  expect((await progress.POST(req("/api/progress", JSON_HEADERS, { item_id: 1, position: 0.4 }))).status).toBe(401);
  expect((await progress.POST(req("/api/progress", SIGNED_IN, { item_id: 1, position: 0.4 }))).status).toBe(415);
  expect((await progress.POST(req("/api/progress", readerUser, { item_id: 1, position: "far" }))).status).toBe(422);
  expect((await progress.POST(req("/api/progress", readerUser, { item_id: 999, position: 0.4 }))).status).toBe(404);
  expect((await progress.POST(req("/api/progress", readerUser, { item_id: 3_000_000_000, position: 0.4 }))).status).toBe(404);
  expect((await progress.POST(req("/api/progress", readerUser, { item_id: 1, position: 0.4 }))).status).toBe(204);
  const rows = await t.db`SELECT username, position FROM reading_progress`;
  expect(rows.map((r) => ({ ...r }))).toEqual([{ username: "andrew", position: 0.4 }]);
});

test("lists: any signed-in user, JSON, known item and list; read back under their name", async () => {
  const body = { item_id: 1, list: "queue", on: true };
  expect((await lists.POST(req("/api/lists", JSON_HEADERS, body))).status).toBe(401);
  expect((await lists.POST(req("/api/lists", SIGNED_IN, body))).status).toBe(415);
  expect((await lists.POST(req("/api/lists", readerUser, { ...body, list: "later" }))).status).toBe(422);
  expect((await lists.POST(req("/api/lists", readerUser, { ...body, on: "yes" }))).status).toBe(422);
  expect((await lists.POST(req("/api/lists", readerUser, { ...body, item_id: 999 }))).status).toBe(404);
  expect((await lists.POST(req("/api/lists", readerUser, { ...body, item_id: 3_000_000_000 }))).status).toBe(404);
  expect(await (await lists.POST(req("/api/lists", readerUser, body))).json()).toEqual({ lists: ["queue"] });
  const get = (name: string, headers: Record<string, string>) =>
    list.GET(new Request("http://x", { headers }), { params: Promise.resolve({ list: name }) });
  expect((await get("queue", {})).status).toBe(401);
  expect((await get("later", SIGNED_IN)).status).toBe(404);
  expect((await (await get("queue", SIGNED_IN)).json()).items.map((r: { title: string }) => r.title)).toEqual(["P"]);
  expect((await (await get("saved", SIGNED_IN)).json()).items).toEqual([]);
});

test("/o opens the original: a read for the owner, off the viewer's Queue; /c takes it off the Queue too", async () => {
  const clicks = async () => (await t.db`SELECT count(*)::int AS n FROM events WHERE type = 'click' AND impression_id IS NULL`)[0].n;
  const queued = async () => (await t.db`SELECT count(*)::int AS n FROM list_items WHERE list = 'queue' AND item_id = 1`)[0].n;
  const ua = { "user-agent": "Mozilla/5.0 (iPhone)" };
  const get = (id: string, headers: Record<string, string>) => open.GET(new Request("http://x", { headers }), { params: Promise.resolve({ itemId: id }) });
  await t.db`INSERT INTO list_items (username, list, item_id, added_at) VALUES ('andrew', 'queue', 1, now()) ON CONFLICT DO NOTHING`;
  const before = await clicks();
  const reader = await get("1", { ...ua, ...SIGNED_IN, "x-authentik-groups": "budgie-user" });
  expect(reader.status).toBe(302);
  expect(reader.headers.get("location")).toBe("https://a.dev/p");
  expect(await clicks()).toBe(before);
  expect(await queued()).toBe(0);
  await get("1", { ...ua, ...SIGNED_IN });
  expect(await clicks()).toBe(before + 1);
  for (const id of ["999", "x", "99999999999"]) expect((await get(id, SIGNED_IN)).status).toBe(404);

  await t.db`INSERT INTO list_items (username, list, item_id, added_at) VALUES ('andrew', 'queue', 1, now())`;
  const c = await import("../c/[token]/route");
  await c.GET(new Request("http://x", { headers: { ...ua, ...SIGNED_IN } }), { params: Promise.resolve({ token: signLink(imp, "l") }) });
  expect(await queued()).toBe(0);
  await t.db`DELETE FROM events WHERE type = 'click'`;
});

test("email links made by Python still redirect and log a read", async () => {
  const resp = await email.GET(new Request("http://x", { headers: { "user-agent": "Mozilla/5.0 (iPhone)" } }), {
    params: Promise.resolve({ token: signEmailLink(imp, "l") }),
  });
  expect(resp.status).toBe(302);
  expect(resp.headers.get("location")).toBe("https://a.dev/p");
  const [{ n }] = await t.db`SELECT count(*)::int AS n FROM events WHERE type = 'click'`;
  expect(n).toBe(1);
  const bad = await email.GET(new Request("http://x"), { params: Promise.resolve({ token: "1.nope" }) });
  expect(bad.status).toBe(404);
});

test("ids beyond int32 are unknown, not errors", async () => {
  expect((await feedback.POST(req("/api/feedback", owner, { impression_id: 99999999999, value: "up" }))).status).toBe(404);
  const del = await import("./sources/[id]/route");
  const r = await del.DELETE(new Request("http://x", { method: "DELETE", headers: owner, body: "{}" }), { params: Promise.resolve({ id: "99999999999" }) });
  expect(r.status).toBe(404);
});

test("reader links log a click like /c and /e, then open /read/<itemId>", async () => {
  const clicks = async () => (await t.db`SELECT count(*)::int AS n FROM events WHERE type = 'click'`)[0].n;
  const ua = { "user-agent": "Mozilla/5.0 (iPhone)" };
  const params = (token: string) => ({ params: Promise.resolve({ token }) });
  const before = await clicks();
  const anon = await reader.GET(new Request("http://x", { headers: ua }), params(signReaderLink(imp, "l")));
  expect(anon.status).toBe(302);
  expect(anon.headers.get("location")).toBe("/read/1");
  expect(await clicks()).toBe(before);
  const mine = await reader.GET(new Request("http://x", { headers: { ...ua, ...SIGNED_IN } }), params(signReaderLink(imp, "l")));
  expect(mine.headers.get("location")).toBe("/read/1");
  expect(await clicks()).toBe(before + 1);
  const mail = await readerEmail.GET(new Request("http://x", { headers: ua }), params(signReaderEmailLink(imp, "l")));
  expect(mail.headers.get("location")).toBe("/read/1");
  expect(await clicks()).toBe(before + 2);
  expect((await reader.GET(new Request("http://x"), params("1.nope"))).status).toBe(404);
  expect((await reader.GET(new Request("http://x"), params(signLink(imp, "l")))).status).toBe(404);
  expect((await readerEmail.GET(new Request("http://x"), params(signEmailLink(imp, "l")))).status).toBe(404);
});

test("re-ingest: owner and JSON only; all stale sources, or one source", async () => {
  await t.db`UPDATE sources SET last_fetched_at = now(), last_error = NULL`;
  await t.db`INSERT INTO sources (id, adapter, input_url, config_key, title, site_domain, created_at, last_fetched_at, last_error) VALUES
    (50, 'rss', 'x', 'k50', 'Never', 'x.dev', now(), NULL, NULL),
    (51, 'rss', 'y', 'k51', 'Broken', 'y.dev', now(), now(), 'Error: boom'),
    (52, 'rss', 'z', 'k52', 'Fine', 'z.dev', now(), now(), NULL)`;
  expect((await ingestStale.POST(req("/api/sources/ingest", JSON_HEADERS, {}))).status).toBe(401);
  expect((await ingestStale.POST(req("/api/sources/ingest", SIGNED_IN, {}))).status).toBe(415);
  const all = await ingestStale.POST(req("/api/sources/ingest", owner, {}));
  expect(await all.json()).toEqual({ results: [{ id: 50, title: "Never", result: 0 }, { id: 51, title: "Broken", result: 0 }] });
  const [{ n }] = await t.db`SELECT count(*)::int AS n FROM sources WHERE last_error IS NOT NULL OR last_fetched_at IS NULL`;
  expect(n).toBe(0);

  const params = (id: string) => ({ params: Promise.resolve({ id }) });
  const one = await ingestOne.POST(req("/api/sources/52/ingest", owner, {}), params("52"));
  expect(await one.json()).toEqual({ results: [{ id: 52, title: "Fine", result: 0 }] });
  expect((await ingestOne.POST(req("/api/sources/999/ingest", owner, {}), params("999"))).status).toBe(404);
  expect((await ingestOne.POST(req("/api/sources/x/ingest", owner, {}), params("x"))).status).toBe(404);
  expect((await ingestOne.POST(req("/api/sources/52/ingest", JSON_HEADERS, {}), params("52"))).status).toBe(401);
});
