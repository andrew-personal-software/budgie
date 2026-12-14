import type { Sql } from "../db";
import { readerHtml } from "../reader";
import { FetchError, fetchAndExtract } from "./extract";
import type { PoliteClient } from "./http";

export type BackfillResult = { filled: number; empty: number; failed: number };

/**
 * Reader HTML for items ingested before the reader: articles (not teasers) that were in an issue and never checked.
 * Fetches each page again and fills only content_html and html_checked_at. A page with no readable article is checked and
 * left NULL; a fetch error leaves it unchecked, so the next run retries it. Safe to re-run.
 */
export async function backfillHtml(db: Sql, client: PoliteClient, now: Date, limit?: number): Promise<BackfillResult> {
  const items = await db<{ id: number; url: string }[]>`
    SELECT i.id, i.url FROM items i
    WHERE i.kind = 'article' AND NOT i.is_teaser AND i.html_checked_at IS NULL AND i.content_html IS NULL
      AND EXISTS (SELECT 1 FROM impressions m WHERE m.item_id = i.id)
    ORDER BY i.id ${limit ? db`LIMIT ${limit}` : db``}`;
  const out: BackfillResult = { filled: 0, empty: 0, failed: 0 };
  for (const item of items) {
    let html: string | null;
    try {
      const [finalUrl, ex] = await fetchAndExtract(item.url, client);
      html = readerHtml(ex.html, finalUrl);
    } catch (e) {
      if (!(e instanceof FetchError)) throw e;
      out.failed++;
      continue;
    }
    await db`UPDATE items SET content_html = ${html}, html_checked_at = ${now} WHERE id = ${item.id} AND content_html IS NULL`;
    out[html ? "filled" : "empty"]++;
  }
  return out;
}
