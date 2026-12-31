import type { Db, Sql } from "./db";
import type { Issue } from "./posts";

const WINDOW_MS = 7 * 86400e3;
const ERROR_MAX = 500;

export type Pick = { item_id: number; source_id: number };

/**
 * Every fresh (7 days) post from active sources that no issue showed yet, newest first. No ranking and no cap: the ranker was
 * deprecated when budgie moved to Vercel. The source is the first active one to carry the post.
 */
export async function issuePicks(db: Db, now: Date): Promise<Pick[]> {
  const since = new Date(now.getTime() - WINDOW_MS);
  return db<Pick[]>`
    SELECT item_id, source_id FROM (
      SELECT DISTINCT ON (i.id) i.id AS item_id, x.source_id, coalesce(i.published_at, i.first_seen_at) AS ref
      FROM items i
      JOIN item_sources x ON x.item_id = i.id JOIN sources s ON s.id = x.source_id AND s.status = 'active'
      WHERE coalesce(i.published_at, i.first_seen_at) >= ${since}
        AND NOT EXISTS (SELECT 1 FROM impressions m WHERE m.item_id = i.id)
      ORDER BY i.id, x.seen_at, x.source_id
    ) p ORDER BY ref DESC, item_id DESC`;
}

const issueOn = async (db: Db, day: string) =>
  (await db<Issue[]>`SELECT id, issue_date::text AS issue_date, status, error FROM issues WHERE issue_date = ${day}`)[0] ?? null;

/** Builds and freezes the issue for `day`. Idempotent; never throws. An ok issue is kept; a failed one is replaced. */
export async function buildIssue(db: Sql, day: string, now: Date): Promise<Issue> {
  const existing = await issueOn(db, day);
  if (existing?.status === "ok") return existing;
  try {
    return (await db.begin(async (t) => {
      if (existing) {
        await t`DELETE FROM issues WHERE id = ${existing.id}`;
      }
      const picks = await issuePicks(t, now);
      const [issue] = await t<Issue[]>`INSERT INTO issues (issue_date, built_at, status)
        VALUES (${day}, ${now}, 'ok') RETURNING id, issue_date::text AS issue_date, status, error`;
      // features.source_id: the source the reader and the page show for the post.
      for (const [n, p] of picks.entries()) {
        await t`INSERT INTO impressions (issue_id, item_id, slot, features)
          VALUES (${issue.id}, ${p.item_id}, ${n + 1}, ${t.json({ source_id: p.source_id })})`;
      }
      return issue;
    })) as Issue;
  } catch (e) {
    console.error(`issue build for ${day} failed`, e);
    const raced = await issueOn(db, day);
    if (raced?.status === "ok") return raced; // a concurrent build won
    const error = String(e).slice(0, ERROR_MAX);
    const [issue] = await db<Issue[]>`INSERT INTO issues (issue_date, built_at, status, error)
      VALUES (${day}, ${now}, 'failed', ${error})
      ON CONFLICT (issue_date) DO UPDATE SET built_at = excluded.built_at, error = excluded.error
      RETURNING id, issue_date::text AS issue_date, status, error`;
    return issue;
  }
}
