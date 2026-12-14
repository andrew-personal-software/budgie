import { signEmailLink, signLink, signReaderEmailLink, signReaderLink } from "./auth";
import { ET, issueDateFor, lastLiveDate } from "./clock";
import type { Db } from "./db";
import { latestThumbs } from "./feedback";
import { lengthLabel, type Media } from "./length";
import { readableSql, readerPath } from "./reader";

export { lengthLabel, type Media } from "./length";

export type Issue = { id: number; issue_date: string; status: string; error: string | null };
export type Post = {
  impressionId: number;
  href: string;
  emailHref: string;
  title: string;
  source: string;
  author: string | null;
  length: string;
  thumbnailUrl: string | null;
  thumb: "up" | "down" | null;
  isTeaser: boolean;
  /** "Read on budgie" (`/r/…`, `/re/…` in the email); null when budgie can't show the post. */
  readerHref: string | null;
  readerEmailHref: string | null;
};

/** The latest ok issue that has gone live (07:00 ET on its date). */
export async function visibleIssue(db: Db, now: Date): Promise<Issue | null> {
  const [row] = await db<Issue[]>`SELECT id, issue_date::text AS issue_date, status, error FROM issues
    WHERE status = 'ok' AND issue_date <= ${lastLiveDate(now)} ORDER BY issue_date DESC LIMIT 1`;
  return row ?? null;
}

export async function issueOn(db: Db, day: string): Promise<Issue | null> {
  const [row] = await db<Issue[]>`SELECT id, issue_date::text AS issue_date, status, error FROM issues WHERE issue_date = ${day}`;
  return row ?? null;
}

/** The issue's posts in slot order, as the page and the email show them. Hrefs are relative. */
export async function issuePosts(db: Db, issueId: number, secret: string): Promise<Post[]> {
  const rows = await db`
    SELECT m.id AS impression_id, i.id AS item_id, i.title, i.author, i.kind, i.word_count, i.media, i.is_teaser, i.site_domain, ${readableSql(db)} AS readable,
      coalesce(fs.title, s1.title, i.site_domain) AS source
    FROM impressions m JOIN items i ON i.id = m.item_id
    LEFT JOIN sources fs ON fs.id = (m.features->>'source_id')::int
    LEFT JOIN LATERAL (SELECT s.title FROM item_sources x JOIN sources s ON s.id = x.source_id
      WHERE x.item_id = i.id ORDER BY x.seen_at LIMIT 1) s1 ON true
    WHERE m.issue_id = ${issueId} ORDER BY m.slot`;
  const thumbs = await latestThumbs(db, rows.map((r) => r.item_id));
  return rows.map((r) => ({
    impressionId: r.impression_id,
    href: `/c/${signLink(r.impression_id, secret)}`,
    emailHref: `/e/${signEmailLink(r.impression_id, secret)}`,
    title: r.title,
    source: r.source,
    author: r.author,
    length: lengthLabel(r as { kind: string; word_count: number; media: Media }),
    thumbnailUrl: r.media?.thumbnail_url ?? null,
    thumb: thumbs.get(r.item_id) ?? null,
    isTeaser: r.is_teaser,
    readerHref: r.readable ? `/r/${signReaderLink(r.impression_id, secret)}` : null,
    readerEmailHref: r.readable ? `/re/${signReaderEmailLink(r.impression_id, secret)}` : null,
  }));
}

export type Read = { url: string; title: string; source: string; author: string | null; length: string; readAt: Date; readerHref: string | null };

/** The owner's clicked posts grouped by ET day, newest first. A post read twice in a day is listed once, at its latest click. */
export async function readHistory(db: Db): Promise<{ day: string; reads: Read[] }[]> {
  const rows = await db`
    SELECT e.created_at, i.id, i.url, i.title, i.author, i.kind, i.word_count, i.media, i.site_domain, s.title AS source, ${readableSql(db)} AS readable
    FROM events e JOIN items i ON i.id = e.item_id
    LEFT JOIN impressions m ON m.id = e.impression_id
    LEFT JOIN sources s ON s.id = (m.features->>'source_id')::int
    WHERE e.type = 'click' ORDER BY e.created_at DESC, e.id DESC`;
  const days = new Map<string, Read[]>();
  const seen = new Set<string>();
  for (const r of rows) {
    const day = issueDateFor(r.created_at);
    if (seen.has(`${day}:${r.id}`)) continue;
    seen.add(`${day}:${r.id}`);
    if (!days.has(day)) days.set(day, []);
    days.get(day)!.push({
      url: r.url, title: r.title, source: r.source ?? r.site_domain, author: r.author,
      length: lengthLabel(r as { kind: string; word_count: number; media: Media }), readAt: r.created_at,
      readerHref: r.readable ? readerPath(r.id) : null,
    });
  }
  return [...days].map(([day, reads]) => ({ day, reads }));
}

export async function archiveRows(db: Db, now: Date): Promise<{ day: string; n: number }[]> {
  return db<{ day: string; n: number }[]>`
    SELECT s.issue_date::text AS day, count(m.id)::int AS n FROM issues s LEFT JOIN impressions m ON m.issue_id = s.id
    WHERE s.status = 'ok' AND s.issue_date <= ${lastLiveDate(now)} GROUP BY s.id ORDER BY s.issue_date DESC`;
}

export type SourceRow = { id: number; title: string; site_domain: string; adapter: string; last_fetched_at: Date | null; last_error: string | null };

export async function activeSources(db: Db): Promise<SourceRow[]> {
  return db<SourceRow[]>`SELECT id, title, site_domain, adapter, last_fetched_at, last_error FROM sources
    WHERE status = 'active' ORDER BY title`;
}

export async function unsubscribe(db: Db, id: number, now: Date): Promise<boolean> {
  const [row] = await db`SELECT status FROM sources WHERE id = ${id}`;
  if (!row) return false;
  if (row.status !== "unsubscribed") await db`UPDATE sources SET status = 'unsubscribed', unsubscribed_at = ${now} WHERE id = ${id}`;
  return true;
}

export const etFormat = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: ET, ...opts });
