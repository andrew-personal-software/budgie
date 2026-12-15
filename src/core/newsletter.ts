import { ET, lastLiveDate } from "./clock";
import type { Db } from "./db";
import { type Issue, issuePosts, lengthLabel, type Media, type Post } from "./posts";
import { readableSql, readerPath } from "./reader";

export type SourceEvent = { type: "added" | "removed"; at: Date; sourceId: number; title: string };
export type NewsletterDay = { day: string; issue: Issue | null; posts: Post[]; events: SourceEvent[] };
export type Paged<T> = { rows: T[]; page: number; pages: number; total: number };

export const DAYS_PER_PAGE = 5;
export const ARTICLES_PER_PAGE = 30;

/** A 1-based page number from a `?page=` value; anything odd is page 1. */
export function pageParam(v: string | string[] | undefined): number {
  const n = Number(Array.isArray(v) ? v[0] : v);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

/**
 * The newsletter timeline, newest day first: every day with a live issue or a source added or removed (ET).
 * Each day has its issue's posts, then that day's source events, oldest first.
 */
export async function newsletterDays(db: Db, now: Date, secret: string, page: number, perPage = DAYS_PER_PAGE): Promise<Paged<NewsletterDay>> {
  const all = (await db<{ day: string }[]>`
    SELECT day::text FROM (
      SELECT issue_date AS day FROM issues WHERE status = 'ok' AND issue_date <= ${lastLiveDate(now)}
      UNION SELECT (created_at AT TIME ZONE ${ET})::date FROM sources WHERE created_at <= ${now}
      UNION SELECT (unsubscribed_at AT TIME ZONE ${ET})::date FROM sources WHERE unsubscribed_at <= ${now}
    ) d ORDER BY day DESC`).map((r) => r.day);
  const pages = Math.max(1, Math.ceil(all.length / perPage));
  const days = all.slice((page - 1) * perPage, page * perPage);
  if (!days.length) return { rows: [], page, pages, total: all.length };

  const issues = await db<Issue[]>`SELECT id, issue_date::text AS issue_date, status, error FROM issues
    WHERE status = 'ok' AND issue_date = ANY(${days}::date[])`;
  const events = await db<(SourceEvent & { day: string })[]>`
    SELECT * FROM (
      SELECT 'added' AS type, created_at AS at, id AS "sourceId", title, (created_at AT TIME ZONE ${ET})::date::text AS day FROM sources
      UNION ALL
      SELECT 'removed', unsubscribed_at, id, title, (unsubscribed_at AT TIME ZONE ${ET})::date::text FROM sources WHERE unsubscribed_at IS NOT NULL
    ) e WHERE day = ANY(${days}::text[]) AND at <= ${now} ORDER BY at, "sourceId"`;
  const rows = await Promise.all(days.map(async (day) => {
    const issue = issues.find((i) => i.issue_date === day) ?? null;
    return {
      day, issue,
      posts: issue ? await issuePosts(db, issue.id, secret) : [],
      events: events.filter((e) => e.day === day).map(({ day: _, ...e }) => e),
    };
  }));
  return { rows, page, pages, total: all.length };
}

export type SourceInfo = {
  id: number; title: string; url: string; domain: string; adapter: string; status: string; icon: string | null;
  addedAt: Date; removedAt: Date | null;
};
export type Article = {
  id: number; url: string; title: string; author: string | null; length: string; date: Date;
  isTeaser: boolean; readerHref: string | null; imageUrl: string | null;
};

/** A source, removed or not, with the articles budgie stored for it, newest first. Null when there is no such source. */
export async function sourceArticles(db: Db, id: number, page: number, perPage = ARTICLES_PER_PAGE):
  Promise<{ source: SourceInfo; articles: Paged<Article> } | null> {
  const [s] = await db`SELECT id, title, input_url, site_domain, adapter, status, icon_url, created_at, unsubscribed_at FROM sources WHERE id = ${id}`;
  if (!s) return null;
  const [{ n }] = await db`SELECT count(*)::int AS n FROM item_sources WHERE source_id = ${id}`;
  const rows = await db`
    SELECT i.id, i.url, i.title, i.author, i.kind, i.word_count, i.media, i.is_teaser, coalesce(i.published_at, i.first_seen_at) AS date,
      ${readableSql(db)} AS readable
    FROM item_sources x JOIN items i ON i.id = x.item_id WHERE x.source_id = ${id}
    ORDER BY date DESC, i.id DESC LIMIT ${perPage} OFFSET ${(page - 1) * perPage}`;
  return {
    source: {
      id: s.id, title: s.title, url: s.input_url, domain: s.site_domain, adapter: s.adapter, status: s.status, icon: s.icon_url,
      addedAt: s.created_at, removedAt: s.unsubscribed_at,
    },
    articles: {
      page, pages: Math.max(1, Math.ceil(n / perPage)), total: n,
      rows: rows.map((r) => ({
        id: r.id, url: r.url, title: r.title, author: r.author, date: r.date, isTeaser: r.is_teaser,
        length: lengthLabel(r as { kind: string; word_count: number; media: Media }),
        readerHref: r.readable ? readerPath(r.id) : null,
        imageUrl: r.media?.thumbnail_url ?? r.media?.image_url ?? s.icon_url ?? null,
      })),
    },
  };
}
