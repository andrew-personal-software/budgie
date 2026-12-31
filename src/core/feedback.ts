import { goLiveAt } from "./clock";
import type { Db } from "./db";

const SCANNER_UA_MARKERS = ["bot", "crawler", "spider", "preview", "safelinks", "proofpoint", "mimecast", "barracuda"];
const CLICK_GRACE_MS = 30_000;

type Impression = { id: number; item_id: number; issue_id: number };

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
