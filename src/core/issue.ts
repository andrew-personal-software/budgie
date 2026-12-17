import type { Db, Sql } from "./db";
import { latestThumbs } from "./feedback";
import type { Issue } from "./posts";
import { type Candidate, features, RANKER_VERSION, rulesScore } from "./rank";

const WINDOW_MS = 7 * 86400e3;
const ERROR_MAX = 500;
const MAX_POSTS = 20;
const PER_SOURCE_CAP = 3;

export type Rng = () => number; // uniform in [0, 1)
export type Pick = { item_id: number; slot: number; is_wildcard: boolean; score: number; features: ReturnType<typeof features> };

/** mulberry32: a small seeded generator, for tests. */
export function seededRandom(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const randint = (rng: Rng, lo: number, hi: number) => lo + Math.floor(rng() * (hi - lo + 1));

function sample<T>(rng: Rng, xs: T[], k: number): T[] {
  const pool = [...xs];
  const out: T[] = [];
  for (let i = 0; i < k; i++) out.push(pool.splice(randint(rng, 0, pool.length - 1), 1)[0]);
  return out;
}

/** Fresh (7 days), unshown posts from active sources, with the features the ranker reads. */
export async function getCandidates(db: Db, now: Date): Promise<Candidate[]> {
  const since = new Date(now.getTime() - WINDOW_MS);
  const items = await db`
    SELECT DISTINCT ON (i.id) i.id, x.source_id, i.author, i.word_count, i.is_teaser, i.kind, i.media,
      coalesce(i.published_at, i.first_seen_at) AS ref
    FROM items i
    JOIN item_sources x ON x.item_id = i.id JOIN sources s ON s.id = x.source_id AND s.status = 'active'
    WHERE coalesce(i.published_at, i.first_seen_at) >= ${since}
      AND NOT EXISTS (SELECT 1 FROM impressions m WHERE m.item_id = i.id)
    ORDER BY i.id, x.seen_at, x.source_id`;
  if (!items.length) return [];

  const thumbs = await latestThumbs(db);
  const ups = new Map<number, number>();
  const downs = new Map<number, number>();
  if (thumbs.size) {
    const links = await db<{ item_id: number; source_id: number }[]>`
      SELECT item_id, source_id FROM item_sources WHERE item_id = ANY(${[...thumbs.keys()]}::int[])`;
    for (const { item_id, source_id } of links) {
      const m = thumbs.get(item_id) === "up" ? ups : downs;
      m.set(source_id, (m.get(source_id) ?? 0) + 1);
    }
  }
  const clicks = new Map(
    (await db<{ item_id: number; n: number }[]>`
      SELECT item_id, count(*)::int AS n FROM events WHERE type = 'click' AND item_id IS NOT NULL GROUP BY item_id`)
      .map((r) => [r.item_id, r.n]),
  );
  const tags = new Map<number, string[]>(
    (await db<{ item_id: number; tags: string[] }[]>`
      SELECT item_id, array_agg(tag ORDER BY tag) AS tags FROM item_tags WHERE item_id = ANY(${items.map((i) => i.id)}::int[]) GROUP BY item_id`)
      .map((r) => [r.item_id, r.tags]),
  );
  return items.map((i) => ({
    item_id: i.id,
    source_id: i.source_id,
    author: i.author,
    word_count: i.word_count,
    is_teaser: i.is_teaser,
    age_hours: Math.round(((now.getTime() - i.ref.getTime()) / 3600e3) * 1000) / 1000,
    source_ups: ups.get(i.source_id) ?? 0,
    source_downs: downs.get(i.source_id) ?? 0,
    clicks: clicks.get(i.id) ?? 0,
    kind: i.kind,
    duration_seconds: i.media?.duration_seconds ?? null,
    tags: tags.get(i.id) ?? [],
  }));
}

/** Top posts by score (ties: clicks, then id), at most 3 per source; 2-3 random wildcards from below the cut. */
export function composeIssue(cands: Candidate[], scores: number[], rng: Rng): Pick[] {
  const order = cands.map((_, i) => i).sort(
    (a, b) => scores[b] - scores[a] || cands[b].clicks - cands[a].clicks || cands[a].item_id - cands[b].item_id);
  const perSource = new Map<number, number>();
  const passing: number[] = [];
  for (const i of order) {
    const n = perSource.get(cands[i].source_id) ?? 0;
    if (n < PER_SOURCE_CAP) {
      perSource.set(cands[i].source_id, n + 1);
      passing.push(i);
    }
  }
  let chosen = passing;
  let wild: number[] = [];
  if (passing.length > MAX_POSTS) {
    const k = rng() < 0.5 ? 2 : 3;
    chosen = passing.slice(0, MAX_POSTS - k);
    wild = sample(rng, passing.slice(MAX_POSTS - k), k);
    for (const w of wild) chosen.splice(randint(rng, 0, chosen.length), 0, w);
  }
  const wildSet = new Set(wild);
  return chosen.map((i, n) => ({
    item_id: cands[i].item_id, slot: n + 1, is_wildcard: wildSet.has(i), score: scores[i], features: features(cands[i]),
  }));
}

const issueOn = async (db: Db, day: string) =>
  (await db<Issue[]>`SELECT id, issue_date::text AS issue_date, status, error FROM issues WHERE issue_date = ${day}`)[0] ?? null;

/** Builds and freezes the issue for `day`. Idempotent; never throws. An ok issue is kept; a failed one is replaced. */
export async function buildIssue(db: Sql, day: string, now: Date, rng: Rng = Math.random, score = rulesScore): Promise<Issue> {
  const existing = await issueOn(db, day);
  if (existing?.status === "ok") return existing;
  try {
    return (await db.begin(async (t) => {
      if (existing) {
        await t`DELETE FROM issues WHERE id = ${existing.id}`;
      }
      const cands = await getCandidates(t, now);
      const picks = composeIssue(cands, cands.map(score), rng);
      const [issue] = await t<Issue[]>`INSERT INTO issues (issue_date, built_at, status, ranker_version)
        VALUES (${day}, ${now}, 'ok', ${RANKER_VERSION}) RETURNING id, issue_date::text AS issue_date, status, error`;
      for (const p of picks) {
        await t`INSERT INTO impressions (issue_id, item_id, slot, is_wildcard, score, features)
          VALUES (${issue.id}, ${p.item_id}, ${p.slot}, ${p.is_wildcard}, ${p.score}, ${t.json(p.features)})`;
      }
      return issue;
    })) as Issue;
  } catch (e) {
    console.error(`issue build for ${day} failed`, e);
    const raced = await issueOn(db, day);
    if (raced?.status === "ok") return raced; // a concurrent build won
    const error = String(e).slice(0, ERROR_MAX);
    const [issue] = await db<Issue[]>`INSERT INTO issues (issue_date, built_at, status, ranker_version, error)
      VALUES (${day}, ${now}, 'failed', ${RANKER_VERSION}, ${error})
      ON CONFLICT (issue_date) DO UPDATE SET built_at = excluded.built_at, error = excluded.error
      RETURNING id, issue_date::text AS issue_date, status, error`;
    return issue;
  }
}
