import type { Db } from "./db";
import { latestThumbs } from "./feedback";

/**
 * A source's name as a URL segment: "Stratechery by Ben Thompson" → "stratechery-by-ben-thompson", "www.theverge.com" →
 * "theverge". At most 32 characters, cut at a word; "post" when nothing is left.
 */
export function sourceSlug(source: string | null | undefined): string {
  const name = (source ?? "").trim().replace(/^www\./i, "").replace(/^([a-z0-9-]+)\.[a-z]{2,}$/i, "$1");
  const slug = name.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const cut = slug.length <= 32 ? slug : slug.slice(0, 33).replace(/-[^-]*$/, "") || slug.slice(0, 32);
  return cut || "post";
}

/** The reader's address: `/read/<source>/<item id>`. Only the id finds the post; the source is there to read. */
export const readerPath = (itemId: number, source?: string | null) => `/read/${sourceSlug(source)}/${itemId}`;

/** `/read/<item id>`: the old reader address, which now redirects to `readerPath`. For links that don't know the source. */
export const legacyReaderPath = (itemId: number) => `/read/${itemId}`;

/** Articles open in budgie's reader (the site in an iframe); videos and podcasts open their own players. */
export const opensInReader = (kind: string) => kind === "article";

export type ReaderItem = { id: number; url: string; title: string; source: string; thumb: "up" | "down" | null };

/** An item as the reader shows it, with its current thumb. The source is the issue's, else the first to carry it. */
export async function readerItem(db: Db, itemId: number): Promise<ReaderItem | null> {
  const [r] = await db`
    SELECT i.id, i.url, i.title, coalesce(fs.title, s1.title, i.site_domain) AS source
    FROM items i
    LEFT JOIN LATERAL (SELECT features FROM impressions WHERE item_id = i.id ORDER BY issue_id DESC, id DESC LIMIT 1) m ON true
    LEFT JOIN sources fs ON fs.id = (m.features->>'source_id')::int
    LEFT JOIN LATERAL (SELECT s.title FROM item_sources x JOIN sources s ON s.id = x.source_id
      WHERE x.item_id = i.id ORDER BY x.seen_at LIMIT 1) s1 ON true
    WHERE i.id = ${itemId}`;
  if (!r) return null;
  const thumb = (await latestThumbs(db, [r.id])).get(r.id) ?? null;
  return { id: r.id, url: r.url, title: r.title, source: r.source, thumb };
}
