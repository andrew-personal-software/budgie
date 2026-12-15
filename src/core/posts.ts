import { signEmailLink, signLink, signReaderEmailLink, signReaderLink } from "./auth";
import { ET, issueDateFor, lastIngestDue, lastLiveDate } from "./clock";
import type { Db } from "./db";
import { latestThumbs } from "./feedback";
import { lengthLabel, type Media } from "./length";
import { FINISHED } from "./progress";
import { type Coverage, readableSql, readerPath } from "./reader";

export { lengthLabel, type Media } from "./length";

export type Issue = { id: number; issue_date: string; status: string; error: string | null };
export type Post = {
  impressionId: number;
  itemId: number;
  href: string;
  emailHref: string;
  title: string;
  source: string;
  author: string | null;
  length: string;
  thumbnailUrl: string | null;
  /** The square preview: video thumbnail, the article's image, then the source icon; null for a letter tile. */
  imageUrl: string | null;
  thumb: "up" | "down" | null;
  isTeaser: boolean;
  /** "Read on budgie" (`/r/…`, `/re/…` in the email); null when budgie can't show the post. */
  readerHref: string | null;
  readerEmailHref: string | null;
};

/** The square preview: video thumbnail, the article's image, then the source icon; null for a letter tile. */
const previewUrl = (media: Media, icon: string | null): string | null => media?.thumbnail_url ?? media?.image_url ?? icon ?? null;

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
      coalesce(fs.title, s1.title, i.site_domain) AS source, coalesce(fs.icon_url, s1.icon_url) AS icon
    FROM impressions m JOIN items i ON i.id = m.item_id
    LEFT JOIN sources fs ON fs.id = (m.features->>'source_id')::int
    LEFT JOIN LATERAL (SELECT s.title, s.icon_url FROM item_sources x JOIN sources s ON s.id = x.source_id
      WHERE x.item_id = i.id ORDER BY x.seen_at LIMIT 1) s1 ON true
    WHERE m.issue_id = ${issueId} ORDER BY m.slot`;
  const thumbs = await latestThumbs(db, rows.map((r) => r.item_id));
  return rows.map((r) => ({
    impressionId: r.impression_id,
    itemId: r.item_id,
    href: `/c/${signLink(r.impression_id, secret)}`,
    emailHref: `/e/${signEmailLink(r.impression_id, secret)}`,
    title: r.title,
    source: r.source,
    author: r.author,
    length: lengthLabel(r as { kind: string; word_count: number; media: Media }),
    thumbnailUrl: r.media?.thumbnail_url ?? null,
    imageUrl: previewUrl(r.media, r.icon),
    thumb: thumbs.get(r.item_id) ?? null,
    isTeaser: r.is_teaser,
    readerHref: r.readable ? `/r/${signReaderLink(r.impression_id, secret)}` : null,
    readerEmailHref: r.readable ? `/re/${signReaderEmailLink(r.impression_id, secret)}` : null,
  }));
}

export type Read = {
  itemId: number; url: string; title: string; source: string; author: string | null; length: string; readAt: Date; readerHref: string | null;
  /** As `Post.imageUrl`. */
  imageUrl: string | null;
};

/** The owner's clicked posts grouped by ET day, newest first. A post read twice in a day is listed once, at its latest click. */
export async function readHistory(db: Db): Promise<{ day: string; reads: Read[] }[]> {
  const rows = await db`
    SELECT e.created_at, i.id, i.url, i.title, i.author, i.kind, i.word_count, i.media, i.site_domain, s.title AS source, ${readableSql(db)} AS readable,
      coalesce(s.icon_url, s1.icon_url) AS icon
    FROM events e JOIN items i ON i.id = e.item_id
    LEFT JOIN impressions m ON m.id = e.impression_id
    LEFT JOIN sources s ON s.id = (m.features->>'source_id')::int
    LEFT JOIN LATERAL (SELECT x.icon_url FROM item_sources y JOIN sources x ON x.id = y.source_id
      WHERE y.item_id = i.id ORDER BY y.seen_at LIMIT 1) s1 ON true
    WHERE e.type = 'click' ORDER BY e.created_at DESC, e.id DESC`;
  const days = new Map<string, Read[]>();
  const seen = new Set<string>();
  for (const r of rows) {
    const day = issueDateFor(r.created_at);
    if (seen.has(`${day}:${r.id}`)) continue;
    seen.add(`${day}:${r.id}`);
    if (!days.has(day)) days.set(day, []);
    days.get(day)!.push({
      itemId: r.id, url: r.url, title: r.title, source: r.source ?? r.site_domain, author: r.author,
      length: lengthLabel(r as { kind: string; word_count: number; media: Media }), readAt: r.created_at,
      readerHref: r.readable ? readerPath(r.id) : null, imageUrl: previewUrl(r.media, r.icon),
    });
  }
  return [...days].map(([day, reads]) => ({ day, reads }));
}

export type Unfinished = {
  title: string; source: string; author: string | null; length: string; readerHref: string;
  /** As `Post.imageUrl`. */
  imageUrl: string | null;
  /** How far down the reader got, 0..1. */
  position: number;
};

/** Posts `username` started in the reader and didn't finish, last read first. */
export async function unfinishedReads(db: Db, username: string, limit = 5): Promise<Unfinished[]> {
  const rows = await db`
    SELECT i.id, i.title, i.author, i.kind, i.word_count, i.media, p.position,
      coalesce(s1.title, i.site_domain) AS source, s1.icon_url AS icon
    FROM reading_progress p JOIN items i ON i.id = p.item_id
    LEFT JOIN LATERAL (SELECT x.title, x.icon_url FROM item_sources y JOIN sources x ON x.id = y.source_id
      WHERE y.item_id = i.id ORDER BY y.seen_at LIMIT 1) s1 ON true
    WHERE p.username = ${username} AND p.position > 0 AND p.position < ${FINISHED} AND ${readableSql(db)}
    ORDER BY p.updated_at DESC, i.id DESC LIMIT ${limit}`;
  return rows.map((r) => ({
    title: r.title, source: r.source, author: r.author,
    length: lengthLabel(r as { kind: string; word_count: number; media: Media }),
    readerHref: readerPath(r.id), imageUrl: previewUrl(r.media, r.icon), position: r.position,
  }));
}

export type SourceRow = {
  id: number; title: string; input_url: string; site_domain: string; adapter: string;
  /** Moves on every fetch, failed or not. */
  last_fetched_at: Date | null;
  /** Moves only when a fetch worked. */
  last_success_at: Date | null;
  last_error: string | null;
  icon_url: string | null;
  has_posts: boolean;
};

export async function activeSources(db: Db): Promise<SourceRow[]> {
  return db<SourceRow[]>`SELECT s.id, s.title, s.input_url, s.site_domain, s.adapter, s.last_fetched_at, s.last_success_at, s.last_error, s.icon_url,
      EXISTS (SELECT 1 FROM item_sources x WHERE x.source_id = s.id) AS has_posts
    FROM sources s WHERE s.status = 'active' ORDER BY s.title`;
}

const when = new Intl.DateTimeFormat("en-US", { timeZone: ET, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
// Sources whose posts are never articles: a reader issue would always show.
const VIDEO_ADAPTERS = new Set(["youtube"]);

/** Active sources that need a re-ingest: failed, never fetched, or missed the last scheduled run. */
export async function staleSourceIds(db: Db, now: Date): Promise<number[]> {
  const due = lastIngestDue(now);
  return (await activeSources(db)).filter((s) => ingestProblem(s, due)).map((s) => s.id);
}

/** Why a source needs a re-ingest, in one sentence, or null: the last fetch failed, it was never fetched, or it missed `due`. */
export function ingestProblem(s: Pick<SourceRow, "last_error" | "last_fetched_at">, due: Date): string | null {
  if (s.last_error) return "The last fetch failed.";
  if (!s.last_fetched_at) return "Never fetched.";
  if (s.last_fetched_at < due) return "Missed the last scheduled fetch.";
  return null;
}

/**
 * One problem with a source, in the shape the sources page shows every error: when (ET, or null when there is no moment),
 * what kind, the message (with an optional link after it), and facts under it.
 */
export type SourceError = {
  type: "ingest" | "reader";
  at: string | null;
  message: string;
  link: { text: string; url: string } | null;
  details: [label: string, value: string][];
};

/**
 * A source's problems, ingest first. Ingest: the fetch failed (at the failed fetch), it missed the scheduled run `due`
 * (from `lastIngestDue`), or it was never fetched. Reader: each recent article that doesn't open in it, with why.
 */
export function sourceErrors(s: SourceRow, due: Date, coverage: Coverage | undefined): SourceError[] {
  const out: SourceError[] = [];
  const lastSuccess: [string, string] = ["Last success", s.last_success_at ? when.format(s.last_success_at) : "never"];
  const ingest = (at: Date | null, message: string, details: [string, string][]) =>
    out.push({ type: "ingest", at: at && when.format(at), message, link: null, details });
  if (s.last_error) ingest(s.last_fetched_at, s.last_error, [lastSuccess]);
  else if (!s.last_fetched_at) ingest(null, "never fetched", []);
  else if (s.last_fetched_at < due) ingest(due, "missed the scheduled fetch", [lastSuccess]);
  if (!VIDEO_ADAPTERS.has(s.adapter)) {
    // No posts at all is not a reader problem. Posts but none checked: they all came in before the reader existed.
    if (!coverage && s.has_posts) {
      out.push({ type: "reader", at: null, message: "all its posts are from before the reader was added, so none were checked", link: null, details: [] });
    }
    for (const f of coverage?.failing ?? []) {
      // Rows checked before reasons were saved have none.
      out.push({ type: "reader", at: when.format(f.checkedAt), message: `${f.reason ?? "reason not recorded"} for`,
        link: { text: f.title, url: f.url }, details: [] });
    }
  }
  return out;
}

export async function unsubscribe(db: Db, id: number, now: Date): Promise<boolean> {
  const [row] = await db`SELECT status FROM sources WHERE id = ${id}`;
  if (!row) return false;
  if (row.status !== "unsubscribed") {
    await db`WITH s AS (UPDATE sources SET status = 'unsubscribed', unsubscribed_at = ${now} WHERE id = ${id} RETURNING id)
      INSERT INTO source_events (source_id, type, at) SELECT id, 'removed', ${now} FROM s`;
  }
  return true;
}

export const etFormat = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: ET, ...opts });
