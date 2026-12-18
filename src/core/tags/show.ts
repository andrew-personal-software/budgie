import type { Db } from "../db";

/** Tags on post cards, to check them while the list is tuned. Off unless BUDGIE_SHOW_TAGS=1: tags are for ranking, not readers. */
export const showTags = (env: Record<string, string | undefined> = process.env) => env.BUDGIE_SHOW_TAGS === "1";

/** The tags of `itemIds` (sorted), by item id. Empty, with no query, when `show` is off. */
export async function cardTags(db: Db, itemIds: number[], show = showTags()): Promise<Map<number, string[]>> {
  if (!show || !itemIds.length) return new Map();
  const rows = await db<{ item_id: number; tags: string[] }[]>`
    SELECT item_id, array_agg(tag ORDER BY tag) AS tags FROM item_tags WHERE item_id = ANY(${itemIds}::int[]) GROUP BY item_id`;
  return new Map(rows.map((r) => [r.item_id, r.tags]));
}
