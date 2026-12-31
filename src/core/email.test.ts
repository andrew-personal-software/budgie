import { afterAll, beforeAll, expect, test } from "vitest";
import { composeDailyEmail, emailJob, type Sender } from "./email";
import type { Issue, Post } from "./posts";
import { testDb } from "./testdb";

const BASE = "https://budgie.example.com";
const issue: Issue = { id: 1, issue_date: "2026-10-27", status: "ok", error: null };
const post = (i: number, o: Partial<Post> = {}): Post => ({
  impressionId: i, itemId: i, href: `/c/tok${i}`, emailHref: `/e/tok${i}`, title: `Post ${i}`, source: "Blog", author: null,
  length: "3 min", thumbnailUrl: null, imageUrl: null, isTeaser: false, readerHref: null, readerEmailHref: null, tags: [], ...o,
});

test("subjects and the Read at line, like the Python email", () => {
  expect(composeDailyEmail(issue, [post(0)], BASE)[0]).toBe("Today's 1 post is ready");
  const [subject, text, html] = composeDailyEmail(issue, [post(1, { author: "Jane Doe" }), post(2, { title: "A <b> & c", isTeaser: true })], BASE + "/");
  expect(subject).toBe("Today's 2 posts are ready");
  expect(text).toBe(`Read at budgie.example.com: ${BASE}/\n\nPost 1\nBlog, Jane Doe, 3 min\n${BASE}/e/tok1\n\nA <b> & c\nBlog, 3 min, subscribers only\n${BASE}/e/tok2`);
  expect(html.startsWith(`<p>Read at <a href="${BASE}/">budgie.example.com</a></p><p><a href="${BASE}/e/tok1">Post 1</a>`)).toBe(true);
  expect(html).toContain(`<a href="${BASE}/e/tok2">A &lt;b&gt; &amp; c</a>`);
});

test("no posts, failed and missing issues", () => {
  expect(composeDailyEmail(issue, [], BASE)).toEqual([
    "No new posts today", `No new posts today. ${BASE}/`, `<p>No new posts today. <a href="${BASE}/">${BASE}/</a></p>`]);
  expect(composeDailyEmail({ ...issue, status: "failed", error: "boom" }, [], BASE)[1]).toBe(`Today's issue failed: boom. ${BASE}/`);
  expect(composeDailyEmail(null, [], BASE)[0]).toBe("Today's issue failed");
});

test("video thumbnails", () => {
  const thumb = "https://i.ytimg.com/vi/v1/mqdefault.jpg";
  const [, , html] = composeDailyEmail(issue, [post(1, { length: "15 min video", thumbnailUrl: thumb })], BASE);
  expect(html).toContain(`</p><p><a href="${BASE}/e/tok1"><img src="${thumb}" alt="" width="240" height="135" style="display:block;border-radius:6px"></a>`);
});

let t: Awaited<ReturnType<typeof testDb>>;
beforeAll(async () => { t = await testDb(); });
afterAll(() => t.drop());

test("the email job sends once, 07:00-09:00 ET, building a missing issue first", async () => {
  const sent: string[] = [];
  const sender: Sender = async (_to, subject) => { sent.push(subject); };
  const cfg = { baseUrl: BASE, linkSecret: "l", emailTo: "me@example.com" };
  // 06:00, 09:00 and 19:00 EDT
  for (const at of ["2026-10-27T10:00:00Z", "2026-10-27T13:00:00Z", "2026-10-27T23:00:00Z"]) {
    expect(await emailJob(t.db, new Date(at), sender, cfg)).toBeNull();
  }
  expect(await emailJob(t.db, new Date("2026-10-27T11:05:00Z"), sender, cfg)).toBe("No new posts today");
  expect(await emailJob(t.db, new Date("2026-10-27T12:05:00Z"), sender, cfg)).toBeNull();
  expect(sent).toEqual(["No new posts today"]);
  const [row] = await t.db`SELECT status, emailed_at FROM issues WHERE issue_date = '2026-10-27'`;
  expect(row.status).toBe("ok");
  expect(row.emailed_at).toBeInstanceOf(Date);
});

test("Read on budgie: only for readable posts, through the /re link", () => {
  const [, text, html] = composeDailyEmail(issue, [post(1, { readerHref: "/r/rt1", readerEmailHref: "/re/rt1" }), post(2)], BASE);
  expect(html.match(/>Read on budgie<\/a>/g)).toHaveLength(1);
  expect(html).toContain(`<a href="${BASE}/re/rt1">Read on budgie</a>`);
  expect(text).toContain(`Post 1\nBlog, 3 min\n${BASE}/e/tok1\nRead on budgie: ${BASE}/re/rt1\n\nPost 2`);
  expect(text.match(/Read on budgie/g)).toHaveLength(1);
});
