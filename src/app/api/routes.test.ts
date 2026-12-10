import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { makeSession, signEmailLink } from "@/core/auth";
import { testDb } from "@/core/testdb";
import { setDb } from "@/server/db";

vi.mock("@/server/python", () => ({
  runPython: vi.fn(async (args: string[]) =>
    args[0] === "subscribe"
      ? (args[1].includes("nofeed") ? null : { id: 4, title: "Netflix" })
      : args[1].includes("nofeed") ? { found: false } : { found: true, adapter: "rss", title: "Netflix", site_domain: "netflixtechblog.com", preview_titles: ["A"] }),
}));

const feedback = await import("./feedback/route");
const sources = await import("./sources/route");
const preview = await import("./sources/preview/route");
const email = await import("../e/[token]/route");

process.env.SESSION_SECRET = "s";
process.env.LINK_SIGNING_SECRET = "l";
process.env.API_TOKEN = "tok";
const JSON_HEADERS = { "content-type": "application/json" };
const owner = { ...JSON_HEADERS, cookie: `nl_session=${makeSession("s")}` };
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
  expect((await feedback.POST(req("/api/feedback", { cookie: owner.cookie }, { impression_id: imp, value: "up" }))).status).toBe(415);
  expect((await feedback.POST(req("/api/feedback", owner, { impression_id: imp, value: "sideways" }))).status).toBe(422);
  expect((await feedback.POST(req("/api/feedback", owner, { impression_id: 999, value: "up" }))).status).toBe(404);
  const ok = await feedback.POST(req("/api/feedback", owner, { impression_id: imp, value: "up" }));
  expect(await ok.json()).toEqual({ value: "up" });
});

test("share sheet: bearer token, 201 or 422 with a message", async () => {
  const bearer = { ...JSON_HEADERS, authorization: "Bearer tok" };
  const made = await sources.POST(req("/api/sources", bearer, { url: "https://netflixtechblog.com" }));
  expect(made.status).toBe(201);
  expect(await made.json()).toEqual({ id: 4, title: "Netflix", message: "Subscribed to Netflix" });
  const none = await sources.POST(req("/api/sources", bearer, { url: "https://nofeed.dev" }));
  expect(none.status).toBe(422);
  expect(await none.json()).toEqual({ message: "No feed found" });
  const p = await preview.POST(req("/api/sources/preview", owner, { url: "https://nofeed.dev" }));
  expect(await p.json()).toEqual({ found: false, message: "No feed found" });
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
