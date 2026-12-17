import type { Viewer } from "./auth";
import type { Db } from "./db";
import type { List } from "./lists";
import { FINISHED } from "./progress";
import { readableSql, readerPath } from "./reader";

/** Opens the original post through budgie (`/o/<id>`), which logs the read and takes the post off the Queue. */
export const originalPath = (itemId: number) => `/o/${itemId}`;

/** What a post card shows, for one signed-in user. */
export type PostCard = {
  itemId: number; url: string; title: string; source: string; author: string | null;
  /** The original, through `originalPath`. */
  originalHref: string;
  /** Budgie's reader, or null when budgie can't show the post. */
  readerHref: string | null;
  /** The square preview: video thumbnail, the article's image, then the source icon; null for a letter tile. */
  imageUrl: string | null;
  /** Every list the post is on for the user. */
  lists: List[];
  /** How far into the post the user got in the reader, 0..1; undefined when they never scrolled it there. */
  position?: number;
  /** As `doneItems`: the card's title is greyed. */
  done: boolean;
};

/**
 * Of `itemIds`, the posts the viewer is done with: read to the end in budgie's reader, or, for a post budgie can't show,
 * opened at all (an owner click; only the owner's clicks are logged).
 */
export async function doneItems(db: Db, v: Viewer, itemIds: number[]): Promise<Set<number>> {
  if (!itemIds.length) return new Set();
  const rows = await db<{ id: number }[]>`
    SELECT i.id FROM items i WHERE i.id = ANY(${itemIds}::int[]) AND (
      EXISTS (SELECT 1 FROM reading_progress p WHERE p.username = ${v.username} AND p.item_id = i.id AND p.position >= ${FINISHED})
      OR (${v.owner}::boolean AND NOT ${readableSql(db)} AND EXISTS (SELECT 1 FROM events e WHERE e.type = 'click' AND e.item_id = i.id)))`;
  return new Set(rows.map((r) => r.id));
}

/** Post cards for `itemIds` and the viewer, by item id. Unknown ids are absent. With no viewer: no lists, progress or done. */
export async function postCards(db: Db, v: Viewer | null, itemIds: number[]): Promise<Map<number, PostCard>> {
  const username = v?.username ?? null; // NULL matches no user's rows
  if (!itemIds.length) return new Map();
  const rows = await db`
    SELECT i.id, i.url, i.title, i.author, i.media, ${readableSql(db)} AS readable, p.position,
      array(SELECT o.list FROM list_items o WHERE o.username = ${username} AND o.item_id = i.id ORDER BY o.list) AS lists,
      coalesce(s1.title, i.site_domain) AS source, s1.icon_url AS icon
    FROM items i
    LEFT JOIN reading_progress p ON p.username = ${username} AND p.item_id = i.id AND p.position > 0
    LEFT JOIN LATERAL (SELECT x.title, x.icon_url FROM item_sources y JOIN sources x ON x.id = y.source_id
      WHERE y.item_id = i.id ORDER BY y.seen_at LIMIT 1) s1 ON true
    WHERE i.id = ANY(${itemIds}::int[])`;
  const done = v ? await doneItems(db, v, itemIds) : new Set<number>();
  return new Map(rows.map((r) => [r.id, {
    itemId: r.id, url: r.url, originalHref: originalPath(r.id), title: r.title, source: r.source, author: r.author, done: done.has(r.id),
    readerHref: r.readable ? readerPath(r.id) : null,
    imageUrl: r.media?.thumbnail_url ?? r.media?.image_url ?? r.icon ?? null,
    lists: r.lists, position: r.position ?? undefined,
  }]));
}
