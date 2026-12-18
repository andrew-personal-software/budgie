import { afterAll, beforeAll, expect, test } from "vitest";
import { goLiveAt, issueDateFor, lastIngestDue, lastLiveDate } from "./clock";
import { isScanner, latestThumbs, recordClick, recordThumb } from "./feedback";
import { issuePosts, lengthLabel, readActivity, sourceErrors, type SourceRow } from "./posts";
import { testDb } from "./testdb";

test("lengthLabel", () => {
  expect(lengthLabel({ kind: "article", word_count: 690, media: null })).toBe("3 min");
  expect(lengthLabel({ kind: "article", word_count: 0, media: null })).toBe("1 min");
  expect(lengthLabel({ kind: "video", word_count: 0, media: { duration_seconds: 900 } })).toBe("15 min video");
  expect(lengthLabel({ kind: "video", word_count: 0, media: null })).toBe("video");
  expect(lengthLabel({ kind: "podcast", word_count: 80, media: { duration_seconds: 2700 } })).toBe("45 min listen");
  expect(lengthLabel({ kind: "podcast", word_count: 80, media: null })).toBe("podcast");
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

test("thumbs: the latest wins, clear is omitted, tied to the latest impression", async () => {
  const now = new Date("2026-12-01T13:00:00Z");
  expect(await recordThumb(t.db, 1, "up", "ua", now)).toBe("up");
  expect(await recordThumb(t.db, 1, "down", "ua", new Date(now.getTime() + 1000))).toBe("down");
  expect(await latestThumbs(t.db, [1])).toEqual(new Map([[1, "down"]]));
  expect(await recordThumb(t.db, 1, "clear", "ua", new Date(now.getTime() + 2000))).toBeNull();
  expect(await recordThumb(t.db, 999, "up", "ua", now)).toBeUndefined();
  const rows = await t.db`SELECT DISTINCT impression_id, issue_id FROM events WHERE item_id = 1 AND type LIKE 'thumb_%'`;
  expect(rows).toEqual([{ impression_id: imp, issue_id: 1 }]);
});

test("thumbs: a post never in an issue takes one too", async () => {
  await t.db`INSERT INTO items (id, canonical_url, url, title, site_domain, first_seen_at) VALUES (900, 'never-shown', 'https://a.dev/never-shown', 'Never shown', 'a.dev', now())`;
  expect(await recordThumb(t.db, 900, "up", "ua", new Date())).toBe("up");
  expect(await t.db`SELECT impression_id, issue_id FROM events WHERE item_id = 900`).toEqual([{ impression_id: null, issue_id: null }]);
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

test("Read on budgie: issue posts and Activity link every article, teasers too, not videos or podcasts", async () => {
  await t.db`INSERT INTO items (id, canonical_url, url, title, site_domain, first_seen_at, kind, is_teaser) VALUES
    (10, 'r', 'https://a.dev/r', 'Article', 'a.dev', now(), 'article', false),
    (11, 'v', 'https://a.dev/v', 'Video', 'a.dev', now(), 'video', false),
    (12, 't', 'https://a.dev/t', 'Teaser', 'a.dev', now(), 'article', true),
    (13, 'n', 'https://a.dev/n', 'Podcast', 'a.dev', now(), 'podcast', false)`;
  const [{ id: articleImp }, { id: videoImp }] = await t.db`INSERT INTO impressions (issue_id, item_id, slot, score) VALUES
    (1, 10, 10, 0), (1, 11, 11, 0), (1, 12, 12, 0), (1, 13, 13, 0) RETURNING id`;
  const posts = Object.fromEntries((await issuePosts(t.db, 1, "secret")).map((p) => [p.title, p]));
  for (const title of ["Article", "Teaser", "P"]) {
    expect(posts[title].readerHref).toMatch(/^\/r\/\d+\./);
    expect(posts[title].readerEmailHref).toMatch(/^\/re\/\d+\./);
  }
  for (const title of ["Video", "Podcast"]) expect([posts[title].readerHref, posts[title].readerEmailHref]).toEqual([null, null]);

  await t.db`INSERT INTO events (type, impression_id, item_id, issue_id, created_at) VALUES
    ('click', ${articleImp}, 10, 1, now()), ('click', ${videoImp}, 11, 1, now()), ('click', ${imp}, 1, 1, now())`;
  const reads = (await readActivity(t.db)).flatMap((d) => d.reads);
  expect(reads.find((r) => r.title === "Article")?.readerHref).toBe("/read/a/10");
  expect(reads.find((r) => r.title === "P")?.readerHref).toBe("/read/a/1");
  expect(reads.find((r) => r.title === "Video")?.readerHref).toBeNull();
});

test("lastIngestDue: the newest 06:00/18:00 ET ingest that has had an hour to finish", () => {
  expect(lastIngestDue(new Date("2026-12-14T23:59:00Z")).toISOString()).toBe("2026-12-14T11:00:00.000Z"); // 18:59 ET: the 18:00 run may still be going
  expect(lastIngestDue(new Date("2026-12-15T00:00:00Z")).toISOString()).toBe("2026-12-14T23:00:00.000Z"); // 19:00 ET
  expect(lastIngestDue(new Date("2026-12-15T11:30:00Z")).toISOString()).toBe("2026-12-14T23:00:00.000Z"); // 06:30 ET next day
  expect(lastIngestDue(new Date("2026-07-01T11:00:00Z")).toISOString()).toBe("2026-07-01T10:00:00.000Z"); // 07:00 EDT
});

test("source errors: ingest only (time, type, message, details)", () => {
  const due = new Date("2026-12-14T23:00:00Z"); // the 18:00 ET run
  const src = (o: Partial<SourceRow> = {}): SourceRow => ({
    id: 1, title: "A", input_url: "https://a.dev/blog", site_domain: "a.dev", adapter: "rss",
    last_fetched_at: due, last_success_at: due, last_error: null, icon_url: null, ...o,
  });
  expect(sourceErrors(src(), due)).toEqual([]);

  const morning = new Date("2026-12-14T11:00:00Z");
  expect(sourceErrors(src({ last_error: "FetchError: HTTP 503", last_success_at: morning }), due)).toEqual([
    { type: "ingest", at: "Dec 14, 6:00 PM", message: "FetchError: HTTP 503", link: null, details: [["Last success", "Dec 14, 6:00 AM"]] },
  ]);
  expect(sourceErrors(src({ last_error: "boom", last_success_at: null }), due)[0].details).toEqual([["Last success", "never"]]);
  expect(sourceErrors(src({ last_fetched_at: morning, last_success_at: morning }), due)).toEqual([
    { type: "ingest", at: "Dec 14, 6:00 PM", message: "missed the scheduled fetch", link: null, details: [["Last success", "Dec 14, 6:00 AM"]] },
  ]);
  expect(sourceErrors(src({ last_fetched_at: null, last_success_at: null }), due)).toEqual([
    { type: "ingest", at: null, message: "never fetched", link: null, details: [] },
  ]);
});

test("post and Activity preview image: video thumbnail, then article image, then source icon, else null", async () => {
  const d = await testDb();
  try {
    await d.db`INSERT INTO sources (id, adapter, input_url, config_key, title, site_domain, created_at, icon_url) VALUES
      (1, 'rss', 'https://a.dev', 'a', 'A', 'a.dev', now(), 'https://a.dev/icon.png'),
      (2, 'rss', 'https://b.dev', 'b', 'B', 'b.dev', now(), NULL)`;
    await d.db`INSERT INTO items (id, canonical_url, url, title, site_domain, first_seen_at, media) VALUES
      (1, '1', 'https://a.dev/1', 'V', 'a.dev', now(), ${d.db.json({ thumbnail_url: "https://yt/t.jpg", image_url: "https://a.dev/x.png" })}),
      (2, '2', 'https://a.dev/2', 'I', 'a.dev', now(), ${d.db.json({ image_url: "https://a.dev/x.png" })}),
      (3, '3', 'https://a.dev/3', 'S', 'a.dev', now(), NULL),
      (4, '4', 'https://b.dev/4', 'N', 'b.dev', now(), NULL)`;
    await d.db`INSERT INTO item_sources (item_id, source_id, seen_at, raw_url) VALUES
      (1, 1, now(), 'x'), (2, 1, now(), 'x'), (3, 1, now(), 'x'), (4, 2, now(), 'x')`;
    await d.db`INSERT INTO issues (id, issue_date, built_at, status) VALUES (1, '2026-12-01', now(), 'ok')`;
    await d.db`INSERT INTO impressions (issue_id, item_id, slot, score) VALUES (1, 1, 1, 0), (1, 2, 2, 0), (1, 3, 3, 0), (1, 4, 4, 0)`;
    const posts = await issuePosts(d.db, 1, "secret");
    expect(posts.map((p) => p.imageUrl)).toEqual(["https://yt/t.jpg", "https://a.dev/x.png", "https://a.dev/icon.png", null]);
    expect(posts[1].thumbnailUrl).toBeNull();
    await d.db`INSERT INTO events (type, impression_id, item_id, issue_id, created_at)
      SELECT 'click', id, item_id, issue_id, now() FROM impressions`;
    const reads = Object.fromEntries((await readActivity(d.db)).flatMap((x) => x.reads).map((r) => [r.title, r.imageUrl]));
    expect(reads).toEqual({ V: "https://yt/t.jpg", I: "https://a.dev/x.png", S: "https://a.dev/icon.png", N: null });
  } finally {
    await d.drop();
  }
});
