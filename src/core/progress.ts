import type { Db } from "./db";

/** Where `username` left off in the item, 0..1 of the article's height; 0 when they never scrolled it. */
export async function readingPosition(db: Db, username: string, itemId: number): Promise<number> {
  const [r] = await db<{ position: number }[]>`SELECT position FROM reading_progress WHERE username = ${username} AND item_id = ${itemId}`;
  return r?.position ?? 0;
}

/** Saves the position, clamped to 0..1. Returns false for an unknown item. */
export async function saveReadingPosition(db: Db, username: string, itemId: number, position: number, now: Date): Promise<boolean> {
  const p = Math.min(1, Math.max(0, position));
  const rows = await db`
    INSERT INTO reading_progress (username, item_id, position, updated_at)
    SELECT ${username}, id, ${p}, ${now} FROM items WHERE id = ${itemId}
    ON CONFLICT (username, item_id) DO UPDATE SET position = EXCLUDED.position, updated_at = EXCLUDED.updated_at
    RETURNING item_id`;
  return rows.length > 0;
}
