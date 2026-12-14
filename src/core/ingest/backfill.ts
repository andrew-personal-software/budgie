import type { Sql } from "../db";
import { readerResult } from "../reader";
import { FetchError, fetchAndExtract } from "./extract";
import { fetchReason, isPermanent, type PoliteClient } from "./http";
import { REINGEST_CONCURRENCY } from "./pipeline";

export type BackfillResult = { filled: number; empty: number; failed: number };

// The sources page judges each source by its newest 20 articles (readerCoverage), so those are worth checking.
const WINDOW = 20;

/**
 * Reader HTML for articles (not teasers) without it that were never checked, or that failed before reasons were saved:
 * every one that was in an issue, plus each source's newest 20. Newest first, several pages at once (one per host at a time).
 * Fills only content_html, html_checked_at and html_reason. No readable article, a 4xx or a robots.txt "no" is checked and
 * left NULL with its reason; a network error or 5xx stays unchecked, so the next run retries it. Safe to re-run.
 */
export async function backfillHtml(db: Sql, client: PoliteClient, now: Date, limit?: number): Promise<BackfillResult> {
  const items = await db<{ id: number; url: string }[]>`
    SELECT i.id, i.url FROM items i
    WHERE i.kind = 'article' AND NOT i.is_teaser AND i.content_html IS NULL
      AND (i.html_checked_at IS NULL OR i.html_reason IS NULL)
      AND (EXISTS (SELECT 1 FROM impressions m WHERE m.item_id = i.id)
        OR i.id IN (SELECT item_id FROM (
          SELECT x.item_id, row_number() OVER (PARTITION BY x.source_id ORDER BY j.first_seen_at DESC, j.id DESC) AS n
          FROM item_sources x JOIN items j ON j.id = x.item_id WHERE j.kind = 'article' AND NOT j.is_teaser) recent
          WHERE n <= ${WINDOW}))
    ORDER BY i.first_seen_at DESC, i.id ${limit ? db`LIMIT ${limit}` : db``}`;
  const out: BackfillResult = { filled: 0, empty: 0, failed: 0 };
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next++];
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
  };
  await Promise.all(Array.from({ length: Math.min(REINGEST_CONCURRENCY, items.length) }, worker));
  return out;
}
