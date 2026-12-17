import { goLiveAt } from "./clock";
import type { Db } from "./db";

const SCANNER_UA_MARKERS = ["bot", "crawler", "spider", "preview", "safelinks", "proofpoint", "mimecast", "barracuda"];
const CLICK_GRACE_MS = 30_000;
export type ThumbValue = "up" | "down" | "clear";
export const THUMB_VALUES: ThumbValue[] = ["up", "down", "clear"];

/** Current thumb per item ("up"/"down"): the latest thumb event wins, clears are omitted. */
export async function latestThumbs(db: Db, itemIds?: number[]): Promise<Map<number, "up" | "down">> {
  if (itemIds && !itemIds.length) return new Map();
  const rows = await db<{ item_id: number; type: string }[]>`
    SELECT DISTINCT ON (item_id) item_id, type FROM events
    WHERE type IN ('thumb_up', 'thumb_down', 'thumb_clear') AND item_id IS NOT NULL
      ${itemIds ? db`AND item_id = ANY(${itemIds}::int[])` : db``}
    ORDER BY item_id, created_at DESC, id DESC`;
  const out = new Map<number, "up" | "down">();
  for (const r of rows) if (r.type !== "thumb_clear") out.set(r.item_id, r.type === "thumb_up" ? "up" : "down");
  return out;
}

type Impression = { id: number; item_id: number; issue_id: number };

/** Returns the item's thumb after this one, or undefined for an unknown item. Ties it to the item's latest impression, if any. */
export async function recordThumb(db: Db, itemId: number, value: ThumbValue, ua: string | null, now: Date) {
  const [item] = await db<{ id: number; impression_id: number | null; issue_id: number | null }[]>`
    SELECT i.id, m.id AS impression_id, m.issue_id FROM items i
    LEFT JOIN LATERAL (SELECT id, issue_id FROM impressions WHERE item_id = i.id ORDER BY issue_id DESC, id DESC LIMIT 1) m ON true
    WHERE i.id = ${itemId}`;
  if (!item) return undefined;
  await db`INSERT INTO events (type, impression_id, item_id, issue_id, created_at, user_agent)
    VALUES (${"thumb_" + value}, ${item.impression_id}, ${item.id}, ${item.issue_id}, ${now}, ${ua})`;
  return (await latestThumbs(db, [item.id])).get(item.id) ?? null;
}

export function isScanner(ua: string | null | undefined): boolean {
  const s = (ua ?? "").toLowerCase();
  return !s || SCANNER_UA_MARKERS.some((m) => s.includes(m));
}

/** The clicked item's URL and id. Logs the click only for the owner, a real browser, and not within 30 s of go-live. */
export async function recordClick(db: Db, impressionId: number, ua: string | null, now: Date, owner: boolean) {
  const [row] = await db<(Impression & { url: string; issue_date: string })[]>`
    SELECT m.id, m.item_id, m.issue_id, i.url, s.issue_date::text AS issue_date
    FROM impressions m JOIN items i ON i.id = m.item_id JOIN issues s ON s.id = m.issue_id
    WHERE m.id = ${impressionId}`;
  if (!row) return null;
  if (owner && !isScanner(ua) && now.getTime() >= goLiveAt(row.issue_date).getTime() + CLICK_GRACE_MS) {
    await db`INSERT INTO events (type, impression_id, item_id, issue_id, created_at, user_agent)
      VALUES ('click', ${row.id}, ${row.item_id}, ${row.issue_id}, ${now}, ${ua})`;
  }
  return { url: row.url, itemId: row.item_id };
}

/**
 * Opening the original from a card that has no impression (`/o/<id>`): the item's URL, or null for an unknown item. Logs a
 * click (a read) only for the owner and a real browser.
 */
export async function recordOpen(db: Db, itemId: number, ua: string | null, now: Date, owner: boolean): Promise<string | null> {
  const [item] = await db<{ url: string }[]>`SELECT url FROM items WHERE id = ${itemId}`;
  if (!item) return null;
  if (owner && !isScanner(ua)) await db`INSERT INTO events (type, item_id, created_at, user_agent) VALUES ('click', ${itemId}, ${now}, ${ua})`;
  return item.url;
}

export async function recordPageView(db: Db, issueId: number, ua: string | null, now: Date): Promise<void> {
  await db`INSERT INTO events (type, issue_id, created_at, user_agent) VALUES ('page_view', ${issueId}, ${now}, ${ua})`;
}
