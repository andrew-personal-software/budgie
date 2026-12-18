import type { Viewer } from "./auth";
import type { Db } from "./db";
import type { List } from "./lists";
import { FINISHED } from "./progress";
import { opensInReader, readerPath } from "./reader";
import { cardTags } from "./tags/show";

/** Opens the original post through budgie (`/o/<id>`), which logs the read and takes the post off the Queue. */
export const originalPath = (itemId: number) => `/o/${itemId}`;

/** What a post card shows, for one signed-in user. */
export type PostCard = {
  itemId: number; url: string; title: string; source: string; author: string | null;
  /** The original, through `originalPath`. */
  originalHref: string;
  /** Budgie's reader (the site in an iframe) for an article; null for a video or podcast. */
  readerHref: string | null;
  /** The square preview: video thumbnail, the article's image, then the source icon; null for a letter tile. */
  imageUrl: string | null;
  /** Every list the post is on for the user. */
  lists: List[];
  /** As `doneItems`: the card's title is greyed. */
  done: boolean;
  /** As `cardTags`: empty unless BUDGIE_SHOW_TAGS=1. */
  tags: string[];
};

/**
 * Of `itemIds`, the posts the viewer is done with: opened in budgie's reader (`markRead`), or opened at all by the owner (an
 * owner click; only the owner's clicks are logged).
 */
export async function doneItems(db: Db, v: Viewer, itemIds: number[]): Promise<Set<number>> {
  if (!itemIds.length) return new Set();
  const rows = await db<{ id: number }[]>`
    SELECT i.id FROM items i WHERE i.id = ANY(${itemIds}::int[]) AND (
      EXISTS (SELECT 1 FROM reading_progress p WHERE p.username = ${v.username} AND p.item_id = i.id AND p.position >= ${FINISHED})
      OR (${v.owner}::boolean AND EXISTS (SELECT 1 FROM events e WHERE e.type = 'click' AND e.item_id = i.id)))`;
  return new Set(rows.map((r) => r.id));
}

/** Post cards for `itemIds` and the viewer, by item id. Unknown ids are absent. With no viewer: no lists, progress or done. */
export async function postCards(db: Db, v: Viewer | null, itemIds: number[]): Promise<Map<number, PostCard>> {
  const username = v?.username ?? null; // NULL matches no user's rows
  if (!itemIds.length) return new Map();
  const rows = await db`
    SELECT i.id, i.url, i.title, i.author, i.media, i.kind,
      array(SELECT o.list FROM list_items o WHERE o.username = ${username} AND o.item_id = i.id ORDER BY o.list) AS lists,
      coalesce(s1.title, i.site_domain) AS source, s1.icon_url AS icon
    FROM items i
    LEFT JOIN LATERAL (SELECT x.title, x.icon_url FROM item_sources y JOIN sources x ON x.id = y.source_id
      WHERE y.item_id = i.id ORDER BY y.seen_at LIMIT 1) s1 ON true
    WHERE i.id = ANY(${itemIds}::int[])`;
  const done = v ? await doneItems(db, v, itemIds) : new Set<number>();
  const tags = await cardTags(db, itemIds);
  return new Map(rows.map((r) => [r.id, {
    itemId: r.id, url: r.url, originalHref: originalPath(r.id), title: r.title, source: r.source, author: r.author, done: done.has(r.id),
    readerHref: opensInReader(r.kind) ? readerPath(r.id, r.source) : null,
    imageUrl: r.media?.thumbnail_url ?? r.media?.image_url ?? r.icon ?? null,
    lists: r.lists,
    tags: tags.get(r.id) ?? [],
  }]));
}
