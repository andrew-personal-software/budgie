import { ET } from "./clock";
import type { Db } from "./db";
import type { Viewer } from "./auth";
import { type PostCard, postCards } from "./cards";

/** "saved" keeps a post; "queue" is what to read next, on the landing page above today's posts. */
export type List = "saved" | "queue";
export const LISTS: List[] = ["saved", "queue"];

/** A post on a list, as its card shows it. */
export type Listed = PostCard;

export type ListEvent = { type: "added" | "removed"; list: List; at: Date; itemId: number };

/** Puts the item on or takes it off the user's list, and logs the change. Returns the item's lists after, or null for an unknown item. */
export async function setListed(db: Db, username: string, itemId: number, list: List, on: boolean, now: Date): Promise<List[] | null> {
  const [item] = await db`SELECT id FROM items WHERE id = ${itemId}`;
  if (!item) return null;
  if (on) {
    await db`WITH x AS (INSERT INTO list_items (username, list, item_id, added_at) VALUES (${username}, ${list}, ${itemId}, ${now})
        ON CONFLICT DO NOTHING RETURNING item_id)
      INSERT INTO list_events (username, list, item_id, type, at) SELECT ${username}, ${list}, item_id, 'added', ${now} FROM x`;
  } else {
    await db`WITH x AS (DELETE FROM list_items WHERE username = ${username} AND list = ${list} AND item_id = ${itemId} RETURNING item_id)
      INSERT INTO list_events (username, list, item_id, type, at) SELECT ${username}, ${list}, item_id, 'removed', ${now} FROM x`;
  }
  return (await listsOf(db, username, [itemId])).get(itemId) ?? [];
}

/** The lists each of `itemIds` is on for the user; items on none are absent. */
export async function listsOf(db: Db, username: string, itemIds: number[]): Promise<Map<number, List[]>> {
  if (!itemIds.length) return new Map();
  const rows = await db<{ item_id: number; list: List }[]>`
    SELECT item_id, list FROM list_items WHERE username = ${username} AND item_id = ANY(${itemIds}::int[]) ORDER BY list`;
  const out = new Map<number, List[]>();
  for (const r of rows) out.set(r.item_id, [...(out.get(r.item_id) ?? []), r.list]);
  return out;
}

/** The viewer's list, last added first, with their reader progress. */
export async function listed(db: Db, v: Viewer, list: List): Promise<Listed[]> {
  const ids = (await db<{ item_id: number }[]>`
    SELECT item_id FROM list_items WHERE username = ${v.username} AND list = ${list} ORDER BY added_at DESC, item_id DESC`).map((r) => r.item_id);
  const cards = await postCards(db, v, ids);
  return ids.flatMap((id) => cards.get(id) ?? []);
}

/** The user's list changes up to `now` by ET day, oldest first within a day. */
export async function listEvents(db: Db, username: string, now: Date): Promise<Map<string, ListEvent[]>> {
  const rows = await db<(ListEvent & { day: string })[]>`
    SELECT type, list, at, item_id AS "itemId", (at AT TIME ZONE ${ET})::date::text AS day
    FROM list_events WHERE username = ${username} AND at <= ${now} ORDER BY at, id`;
  const out = new Map<string, ListEvent[]>();
  for (const { day, ...e } of rows) out.set(day, [...(out.get(day) ?? []), e]);
  return out;
}

/**
 * The user opened the post in the reader: it leaves their Queue and counts as read (`doneItems`). A `reading_progress` row at
 * 1 is the record; the table is from when the reader saved how far down the page they got. The queue removal is not logged.
 */
export async function markRead(db: Db, username: string, itemId: number, now: Date): Promise<void> {
  await leaveQueue(db, username, itemId);
  await db`INSERT INTO reading_progress (username, item_id, position, updated_at) VALUES (${username}, ${itemId}, 1, ${now})
    ON CONFLICT (username, item_id) DO UPDATE SET position = 1, updated_at = EXCLUDED.updated_at`;
}

/** The user opened the post: it leaves their Queue. Not logged; the read is the activity. */
export async function leaveQueue(db: Db, username: string, itemId: number): Promise<void> {
  await db`DELETE FROM list_items WHERE username = ${username} AND list = 'queue' AND item_id = ${itemId}`;
}
