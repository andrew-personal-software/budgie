import type { Sql } from "../db";
import { readerResult } from "../reader";
import { FetchError, fetchAndExtract } from "./extract";
import { fetchReason, isPermanent, type PoliteClient } from "./http";

export type BackfillResult = { filled: number; empty: number; failed: number };

/**
 * Reader HTML for items ingested before the reader: articles (not teasers) that were in an issue and never checked.
 * Fetches each page again and fills only content_html and html_checked_at. A page with no readable article, a 4xx or a robots.txt "no" is
 * checked and left NULL; a network error or 5xx leaves it unchecked, so the next run retries it. Safe to re-run.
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
    let reason: string | null;
    try {
      const [finalUrl, ex] = await fetchAndExtract(item.url, client);
      ({ html, reason } = readerResult(ex.html, finalUrl, ex.htmlReason));
    } catch (e) {
      if (!(e instanceof FetchError)) throw e;
      if (!isPermanent(e)) {
        out.failed++;
        continue;
      }
      // A dead link or a robots.txt "no": checked, so it never blocks a --limit run.
      html = null;
      reason = fetchReason(e);
    }
    await db`UPDATE items SET content_html = ${html}, html_checked_at = ${now}, html_reason = ${reason}
      WHERE id = ${item.id} AND content_html IS NULL`;
    out[html ? "filled" : "empty"]++;
  }
  return out;
}
