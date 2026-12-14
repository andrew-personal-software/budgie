import { afterEach, beforeEach, expect, test } from "vitest";
import { READER_MIN_WORDS } from "../reader";
import { testDb } from "../testdb";
import { backfillHtml } from "./backfill";
import { FakeWeb } from "./fakeweb";

const NOW = new Date("2026-12-14T12:00:00Z");
const SITE = "https://a.dev";
const good = `<html><body><article><h1>Good</h1><p>${"Engineers build reliable systems with care and patience over many years. ".repeat(Math.ceil(READER_MIN_WORDS / 5))}</p></article></body></html>`;
const junk = "<html><body><nav>Home</nav></body></html>";

let t: Awaited<ReturnType<typeof testDb>>;
beforeEach(async () => {
  t = await testDb();
  await t.db`INSERT INTO items (id, canonical_url, url, title, site_domain, first_seen_at, text, content_html) VALUES
    (1, 'good', ${`${SITE}/good`}, 'Good', 'a.dev', now(), 'old text', NULL),
    (2, 'junk', ${`${SITE}/junk`}, 'Junk', 'a.dev', now(), 'old text', NULL),
    (3, 'down', ${`${SITE}/down`}, 'Down', 'a.dev', now(), 'old text', NULL),
    (4, 'never', ${`${SITE}/never`}, 'Never in an issue', 'a.dev', now(), 'old text', NULL),
    (5, 'has', ${`${SITE}/has`}, 'Has HTML', 'a.dev', now(), 'old text', '<p>kept</p>')`;
  await t.db`INSERT INTO issues (id, issue_date, built_at, status) VALUES (1, '2026-12-01', now(), 'ok')`;
  await t.db`INSERT INTO impressions (issue_id, item_id, slot, score) VALUES (1, 1, 1, 0), (1, 2, 2, 0), (1, 3, 3, 0), (1, 5, 5, 0)`;
});
afterEach(() => t.drop());

test("backfill fills past issue items once, retries only network failures, touches nothing else", async () => {
  const web = new FakeWeb({ [`${SITE}/good`]: good, [`${SITE}/junk`]: junk, [`${SITE}/down`]: { status: 500 }, [`${SITE}/has`]: good, [`${SITE}/never`]: good });
  expect(await backfillHtml(t.db, web.client(), NOW)).toEqual({ filled: 1, empty: 1, failed: 1 });
  expect(web.urls().sort()).toEqual([`${SITE}/down`, `${SITE}/good`, `${SITE}/junk`]);

  const rows = Object.fromEntries((await t.db`SELECT id, title, text, content_html, html_checked_at FROM items`).map((r) => [r.id, r]));
  expect(rows[1].content_html).toContain("Engineers build");
  expect(rows[1].html_checked_at).toEqual(NOW);
  expect(rows[2]).toMatchObject({ content_html: null, html_checked_at: NOW });
  expect(rows[3]).toMatchObject({ content_html: null, html_checked_at: null });
  expect(rows[4]).toMatchObject({ content_html: null, html_checked_at: null });
  expect(rows[5]).toMatchObject({ content_html: "<p>kept</p>" });
  expect(await t.db`SELECT DISTINCT text FROM items`).toEqual([{ text: "old text" }]);

  const again = new FakeWeb({ [`${SITE}/down`]: good });
  expect(await backfillHtml(t.db, again.client(), NOW)).toEqual({ filled: 1, empty: 0, failed: 0 });
  expect(again.urls()).toEqual([`${SITE}/down`]);
});

test("backfill takes a limit", async () => {
  const web = new FakeWeb({ [`${SITE}/good`]: good, [`${SITE}/junk`]: junk, [`${SITE}/down`]: good });
  expect(await backfillHtml(t.db, web.client(), NOW, 1)).toEqual({ filled: 1, empty: 0, failed: 0 });
  expect(web.urls()).toEqual([`${SITE}/good`]);
});

test("backfill marks dead links and robots-blocked pages checked, so they never block a --limit run", async () => {
  await t.db`INSERT INTO items (id, canonical_url, url, title, site_domain, first_seen_at) VALUES
    (6, 'gone', 'https://a.dev/gone', 'Gone', 'a.dev', now()), (7, 'blocked', 'https://b.dev/blocked', 'Blocked', 'b.dev', now())`;
  await t.db`INSERT INTO impressions (issue_id, item_id, slot, score) VALUES (1, 6, 6, 0), (1, 7, 7, 0)`;
  const routes = { [`${SITE}/good`]: good, [`${SITE}/junk`]: junk, [`${SITE}/down`]: { status: 503 }, [`${SITE}/gone`]: { status: 404 },
    "https://b.dev/robots.txt": "User-agent: *\nDisallow: /\n" };
  expect(await backfillHtml(t.db, new FakeWeb(routes).client(), NOW)).toEqual({ filled: 1, empty: 3, failed: 1 });
  const checked = await t.db`SELECT id FROM items WHERE html_checked_at IS NOT NULL ORDER BY id`;
  const reasons = Object.fromEntries((await t.db`SELECT id, html_reason FROM items WHERE id IN (2, 6, 7)`).map((r) => [r.id, r.html_reason]));
  expect(reasons).toEqual({ 2: "no article found", 6: "HTTP 404", 7: "blocked by robots.txt" });
  expect(checked.map((r) => r.id)).toEqual([1, 2, 6, 7]);
  const again = new FakeWeb(routes);
  expect(await backfillHtml(t.db, again.client(), NOW, 1)).toEqual({ filled: 0, empty: 0, failed: 1 });
  expect(again.urls()).toEqual([`${SITE}/down`]);
});
