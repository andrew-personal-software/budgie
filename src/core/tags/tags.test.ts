import { afterEach, beforeEach, expect, test } from "vitest";
import { testDb } from "../testdb";
import { FakeInference } from "./fakeinference";
import { addTag, mapTags, tagJob, tagsReport } from "./tags";
import { cardTags, showTags } from "./show";

const NOW = new Date("2026-12-17T11:15:00Z");
const MODEL = "test-model";
const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");

let t: Awaited<ReturnType<typeof testDb>>;
let fake: FakeInference;
const lines: string[] = [];
const run = (o: { all?: boolean } = {}) => tagJob(t.db, fake.inference(), { now: NOW, model: MODEL, log: (l) => lines.push(l), ...o });
const itemTags = async () =>
  (await t.db<{ item_id: number; tag: string }[]>`SELECT item_id, tag FROM item_tags ORDER BY item_id, tag`).map((r) => `${r.item_id}:${r.tag}`);

beforeEach(async () => {
  t = await testDb();
  fake = new FakeInference();
  lines.length = 0;
  await t.db`INSERT INTO items (id, canonical_url, url, title, site_domain, first_seen_at, text, word_count, kind, is_teaser) VALUES
    (1, '1', '1', 'Postgres in Rust', 'a.dev', ${NOW}, ${words(300)}, 300, 'article', false),
    (2, '2', '2', 'Kafka at scale', 'b.dev', ${NOW}, ${words(200)}, 200, 'article', false),
    (3, '3', '3', 'too short', 'a.dev', ${NOW}, ${words(100)}, 100, 'article', false),
    (4, '4', '4', 'a video', 'a.dev', ${NOW}, ${words(500)}, 500, 'video', false),
    (5, '5', '5', 'a teaser', 'a.dev', ${NOW}, ${words(500)}, 500, 'article', true)`;
});
afterEach(async () => t.drop());

test("mapTags: manual alias, then exact match, then llm alias; no duplicates", () => {
  const list = new Set(["databases", "rust", "stream processing"]);
  const aliases = new Map([
    ["ai", { tag: null, origin: "manual" as const }],
    ["rust lang", { tag: "rust", origin: "llm" as const }],
    ["kafka", { tag: "stream processing", origin: "llm" as const }],
    ["ruby", { tag: null, origin: "llm" as const }],
  ]);
  expect(mapTags(["ai", "databases", "rust lang", "kafka", "ruby", "rust", "never seen"], list, aliases)).toEqual(["databases", "rust", "stream processing"]);
});

test("the migration seeds 72 tags and the alias table", async () => {
  const [{ n }] = await t.db<{ n: number }[]>`SELECT count(*)::int AS n FROM tags`;
  expect(n).toBe(72);
  const rows = await t.db`SELECT free_tag, tag, origin FROM tag_aliases WHERE free_tag IN ('ai', 'fintech', 'apache flink', 'advertising') ORDER BY free_tag`;
  expect(rows.map((r) => [r.free_tag, r.tag, r.origin])).toEqual([
    ["advertising", null, "llm"], ["ai", null, "manual"], ["apache flink", "stream processing", "llm"], ["fintech", "payments", "manual"],
  ]);
});

test("a cold service: wakes, waits through loading, tags long articles only", async () => {
  fake.health = [503, 503, 503, 200];
  fake.freeTags = (user) => (user.includes("Kafka") ? ["Kafka", "AI", "distributed  systems"] : ["databases", "rust lang"]);
  fake.alias = (tag) => (tag === "rust lang" ? "rust" : tag === "kafka" ? "stream processing" : "none");
  expect(await run()).toBe(0);
  expect(fake.paths().slice(0, 5)).toEqual(["POST /wake", "GET /health", "GET /health", "GET /health", "GET /health"]);
  expect(fake.clock).toBe(15_000);
  const open = await t.db`SELECT item_id, model, tags FROM item_tags_open ORDER BY item_id`;
  expect(open.map((r) => [r.item_id, r.model, r.tags])).toEqual([[1, MODEL, ["databases", "rust lang"]], [2, MODEL, ["kafka", "ai", "distributed systems"]]]);
  expect(await itemTags()).toEqual(["1:databases", "1:rust", "2:distributed systems", "2:stream processing"]);
  const asked = fake.calls.filter((c) => c.path === "/v1/chat/completions" && JSON.stringify(c.body).includes("Tag: "));
  expect(asked.length).toBe(2); // "kafka" and "rust lang"; "ai" is on the drop list, the rest are list tags
  const body = fake.calls.find((c) => c.path === "/v1/chat/completions")!.body!;
  expect(body).toMatchObject({ temperature: 0, chat_template_kwargs: { enable_thinking: false }, response_format: { type: "json_schema" } });
});

test("a service that never gets ready: exits 1 with no chat calls; the next good run tags the posts", async () => {
  fake.health = [503];
  expect(await run()).toBe(1);
  expect(fake.clock).toBe(240_000);
  expect(fake.paths().filter((p) => p.includes("chat"))).toEqual([]);
  expect(lines).toContain("inference service not ready after 4 minutes");
  fake.health = [200];
  expect(await run()).toBe(0);
  expect((await itemTags()).length).toBeGreaterThan(0);
});

test("nothing to tag: no calls at all", async () => {
  await run();
  fake.calls = [];
  expect(await run()).toBe(0);
  expect(fake.calls).toEqual([]);
  expect(lines).toContain("nothing to tag");
});

test("a server with no wake route (llama-server) counts as awake; auth headers go on every call", async () => {
  fake.wakeStatus = 404;
  await tagJob(t.db, fake.inference({ key: "wk-1", secret: "ws-1" }), { now: NOW, model: MODEL, log: () => {} });
  expect(await itemTags()).toContain("1:databases");
  expect(fake.calls.every((c) => c.headers.get("Modal-Key") === "wk-1" && c.headers.get("Modal-Secret") === "ws-1")).toBe(true);
});

test("chat calls that keep failing: exit 1, posts stay untagged", async () => {
  fake.chatStatus = 500;
  expect(await run()).toBe(1);
  const [{ n }] = await t.db<{ n: number }[]>`SELECT count(*)::int AS n FROM item_tags_open`;
  expect(n).toBe(0);
});

test("tags report and tags add: no stage 1 calls; none aliases are asked again", async () => {
  fake.freeTags = () => ["databases", "search ads", "search"];
  await run();
  expect(await tagsReport(t.db)).toEqual([{ free_tag: "search", posts: 2 }, { free_tag: "search ads", posts: 2 }]);
  expect(await itemTags()).toEqual(["1:databases", "2:databases"]);

  fake.calls = [];
  expect(await addTag(t.db, "  Search ", NOW)).toEqual({ tag: "search", reopened: 63 });
  expect(fake.calls).toEqual([]);
  expect(await itemTags()).toEqual(["1:databases", "1:search", "2:databases", "2:search"]);

  fake.alias = (tag) => (tag === "search ads" ? "search" : "none");
  expect(await run()).toBe(0);
  expect(fake.calls.filter((c) => c.path.includes("chat")).every((c) => JSON.stringify(c.body).includes("Tag: "))).toBe(true);
  const [{ tag }] = await t.db`SELECT tag FROM tag_aliases WHERE free_tag = 'search ads'`;
  expect(tag).toBe("search");
});

test("cardTags: sorted tags by item, only when BUDGIE_SHOW_TAGS=1", async () => {
  await t.db`INSERT INTO item_tags (item_id, tag) VALUES (1, 'rust'), (1, 'databases'), (2, 'stream processing')`;
  expect(await cardTags(t.db, [1, 2, 3], true)).toEqual(new Map([[1, ["databases", "rust"]], [2, ["stream processing"]]]));
  expect(await cardTags(t.db, [1, 2, 3], false)).toEqual(new Map());
  expect([showTags({ BUDGIE_SHOW_TAGS: "1" }), showTags({ BUDGIE_SHOW_TAGS: "0" }), showTags({})]).toEqual([true, false, false]);
});
