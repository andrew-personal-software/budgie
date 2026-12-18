import { ET, lastLiveDate } from "./clock";
import type { Db } from "./db";
import { type Issue, issueOn, issuePosts, type Post } from "./posts";
import { opensInReader, readerPath } from "./reader";
import { cardTags } from "./tags/show";

export type SourceEvent = { type: "added" | "removed"; at: Date; sourceId: number; title: string; domain: string; icon: string | null };
export type Paged<T> = { rows: T[]; page: number; pages: number; total: number };

export const ARTICLES_PER_PAGE = 30;

/** A 1-based page number from a `?page=` value; anything odd is page 1. */
export function pageParam(v: string | string[] | undefined): number {
  const n = Number(Array.isArray(v) ? v[0] : v);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

export type PastIssue = Issue & { postCount: number };

/** Live ok issues with posts before `day`, newest first, with their post counts: the past days under the landing page. */
export async function pastIssues(db: Db, now: Date, day: string, limit: number): Promise<PastIssue[]> {
  return db<PastIssue[]>`
    SELECT s.id, s.issue_date::text AS issue_date, s.status, s.error, count(m.id)::int AS "postCount"
    FROM issues s JOIN impressions m ON m.issue_id = s.id
    WHERE s.status = 'ok' AND s.issue_date < ${day} AND s.issue_date <= ${lastLiveDate(now)}
    GROUP BY s.id ORDER BY s.issue_date DESC LIMIT ${limit}`;
}

/** A live ok issue's posts, and the past day before it; null when `day` has no such issue. */
export async function pastDay(db: Db, now: Date, day: string, secret: string): Promise<{ posts: Post[]; next: PastIssue | null } | null> {
  if (day > lastLiveDate(now)) return null;
  const issue = await issueOn(db, day);
  if (issue?.status !== "ok") return null;
  return { posts: await issuePosts(db, issue.id, secret), next: (await pastIssues(db, now, day, 1))[0] ?? null };
}

/** Sources added and removed up to `now`, by ET day, oldest first in each day. `days` limits it to those days. */
export async function sourceEvents(db: Db, now: Date, days?: string[]): Promise<Map<string, SourceEvent[]>> {
  const rows = await db<(SourceEvent & { day: string; id: number })[]>`
    SELECT * FROM (
      SELECT e.id, e.type, e.at, e.source_id AS "sourceId", s.title, s.site_domain AS domain, s.icon_url AS icon, (e.at AT TIME ZONE ${ET})::date::text AS day
      FROM source_events e JOIN sources s ON s.id = e.source_id
    ) e WHERE at <= ${now} ${days ? db`AND day = ANY(${days}::text[])` : db``} ORDER BY at, id`;
  const out = new Map<string, SourceEvent[]>();
  for (const { day, id: _, ...e } of rows) {
    if (!out.has(day)) out.set(day, []);
    out.get(day)!.push(e);
  }
  return out;
}

export type SourceInfo = {
  id: number; title: string; url: string; domain: string; adapter: string; status: string; icon: string | null;
  addedAt: Date; removedAt: Date | null;
};
export type Article = {
  id: number; url: string; title: string; author: string | null; date: Date;
  isTeaser: boolean; readerHref: string | null; imageUrl: string | null;
  /** As `cardTags`: empty unless BUDGIE_SHOW_TAGS=1. */
  tags: string[];
};

/** A source, removed or not, with the articles budgie stored for it, newest first. Null when there is no such source. */
export async function sourceArticles(db: Db, id: number, page: number, perPage = ARTICLES_PER_PAGE):
  Promise<{ source: SourceInfo; articles: Paged<Article> } | null> {
  const [s] = await db`SELECT id, title, input_url, site_domain, adapter, status, icon_url, created_at, unsubscribed_at FROM sources WHERE id = ${id}`;
  if (!s) return null;
  const [{ n }] = await db`SELECT count(*)::int AS n FROM item_sources WHERE source_id = ${id}`;
  const rows = await db`
    SELECT i.id, i.url, i.title, i.author, i.kind, i.word_count, i.media, i.is_teaser, coalesce(i.published_at, i.first_seen_at) AS date
    FROM item_sources x JOIN items i ON i.id = x.item_id WHERE x.source_id = ${id}
    ORDER BY date DESC, i.id DESC LIMIT ${perPage} OFFSET ${(page - 1) * perPage}`;
  const tags = await cardTags(db, rows.map((r) => r.id));
  return {
    source: {
      id: s.id, title: s.title, url: s.input_url, domain: s.site_domain, adapter: s.adapter, status: s.status, icon: s.icon_url,
      addedAt: s.created_at, removedAt: s.unsubscribed_at,
    },
    articles: {
      page, pages: Math.max(1, Math.ceil(n / perPage)), total: n,
      rows: rows.map((r) => ({
        id: r.id, url: r.url, title: r.title, author: r.author, date: r.date, isTeaser: r.is_teaser,
        readerHref: opensInReader(r.kind) ? readerPath(r.id, s.title) : null,
        imageUrl: r.media?.thumbnail_url ?? r.media?.image_url ?? s.icon_url ?? null,
        tags: tags.get(r.id) ?? [],
      })),
    },
  };
}
