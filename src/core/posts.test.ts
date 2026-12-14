import { afterAll, beforeAll, expect, test } from "vitest";
import { goLiveAt, issueDateFor, lastLiveDate } from "./clock";
import { isScanner, latestThumbs, recordClick, recordThumb } from "./feedback";
import { lengthLabel } from "./posts";
import { testDb } from "./testdb";

test("lengthLabel", () => {
  expect(lengthLabel({ kind: "article", word_count: 690, media: null })).toBe("3 min");
  expect(lengthLabel({ kind: "article", word_count: 0, media: null })).toBe("1 min");
  expect(lengthLabel({ kind: "video", word_count: 0, media: { duration_seconds: 900 } })).toBe("15 min video");
  expect(lengthLabel({ kind: "video", word_count: 0, media: null })).toBe("video");
});

test("issue dates are US Eastern", () => {
  expect(issueDateFor(new Date("2026-12-02T03:00:00Z"))).toBe("2026-12-01");
  expect(goLiveAt("2026-12-01").toISOString()).toBe("2026-12-01T12:00:00.000Z");
  expect(goLiveAt("2026-07-01").toISOString()).toBe("2026-07-01T11:00:00.000Z");
  expect(lastLiveDate(new Date("2026-12-01T11:59:00Z"))).toBe("2026-11-30");
  expect(lastLiveDate(new Date("2026-12-01T12:00:00Z"))).toBe("2026-12-01");
});

test("scanners", () => {
  expect(isScanner(null)).toBe(true);
  expect(isScanner("Mozilla/5.0 Safelinks")).toBe(true);
  expect(isScanner("Mozilla/5.0 (iPhone)")).toBe(false);
});

let t: Awaited<ReturnType<typeof testDb>>;
let imp: number;
beforeAll(async () => {
  t = await testDb();
  await t.db`INSERT INTO items (id, canonical_url, url, title, site_domain, first_seen_at) VALUES (1, 'u', 'https://a.dev/p', 'P', 'a.dev', now())`;
  await t.db`INSERT INTO issues (id, issue_date, built_at, status) VALUES (1, '2026-12-01', now(), 'ok')`;
  [{ id: imp }] = await t.db`INSERT INTO impressions (issue_id, item_id, slot, score) VALUES (1, 1, 1, 0.5) RETURNING id`;
});
afterAll(() => t.drop());

test("thumbs: the latest wins, clear is omitted", async () => {
  const now = new Date("2026-12-01T13:00:00Z");
  expect(await recordThumb(t.db, imp, "up", "ua", now)).toBe("up");
  expect(await recordThumb(t.db, imp, "down", "ua", new Date(now.getTime() + 1000))).toBe("down");
  expect(await latestThumbs(t.db, [1])).toEqual(new Map([[1, "down"]]));
  expect(await recordThumb(t.db, imp, "clear", "ua", new Date(now.getTime() + 2000))).toBeNull();
  expect(await recordThumb(t.db, 999, "up", "ua", now)).toBeUndefined();
});

test("clicks: owner, real browser, after the grace only", async () => {
  const ua = "Mozilla/5.0 (iPhone)";
  const live = new Date("2026-12-01T12:00:00Z");
  const clicks = async () => (await t.db`SELECT count(*)::int AS n FROM events WHERE type = 'click'`)[0].n;
  expect(await recordClick(t.db, imp, ua, new Date(live.getTime() + 10e3), true)).toEqual({ url: "https://a.dev/p", itemId: 1 });
  expect(await clicks()).toBe(0);
  await recordClick(t.db, imp, ua, new Date(live.getTime() + 60e3), false);
  await recordClick(t.db, imp, "bot", new Date(live.getTime() + 60e3), true);
  expect(await clicks()).toBe(0);
  await recordClick(t.db, imp, ua, new Date(live.getTime() + 60e3), true);
  expect(await clicks()).toBe(1);
  expect(await recordClick(t.db, 999, ua, live, true)).toBeNull();
});
