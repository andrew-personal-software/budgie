import sanitizeHtml from "sanitize-html";
import type { Db } from "./db";
import { latestThumbs } from "./feedback";
import { htmlToText, wordCount } from "./ingest/extract";
import { lengthLabel, type Media } from "./length";

// Below this many words an extraction is junk or a stub: the post links to the original instead.
export const READER_MIN_WORDS = 100;

const TAGS = ["p", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "pre", "code", "em", "strong", "b", "i", "sup", "sub",
  "br", "hr", "a", "img", "figure", "figcaption", "table", "thead", "tbody", "tr", "th", "td"];

function absolute(url: string | undefined, base: string): string | null {
  if (!url?.trim()) return null;
  try {
    const u = new URL(url.trim(), base);
    return u.protocol === "http:" || u.protocol === "https:" || u.protocol === "mailto:" ? u.href : null;
  } catch {
    return null;
  }
}

/**
 * "a.jpg 1x, b.jpg 2x" → [["a.jpg", "1x"], ["b.jpg", "2x"]], the way browsers read it: a URL runs to the next whitespace, so
 * commas inside one (Substack's "w_424,c_limit") stay in it; only a comma after the URL or its descriptors ends a candidate.
 */
function parseSrcset(srcset: string): [string, string][] {
  const out: [string, string][] = [];
  let i = 0;
  while (i < srcset.length) {
    while (i < srcset.length && /[\s,]/.test(srcset[i])) i++;
    const start = i;
    while (i < srcset.length && !/\s/.test(srcset[i])) i++;
    let url = srcset.slice(start, i);
    let descriptor = "";
    if (url.endsWith(",")) {
      url = url.replace(/,+$/, "");
    } else {
      const d = i;
      while (i < srcset.length && srcset[i] !== ",") i++;
      descriptor = srcset.slice(d, i).trim();
    }
    if (url) out.push([url, descriptor]);
  }
  return out;
}

/** A srcset with each URL made absolute; candidates that can't be resolved are dropped. */
function absoluteSrcset(srcset: string | undefined, base: string): string | null {
  const out = parseSrcset(srcset ?? "").flatMap(([url, descriptor]) => {
    const abs = absolute(url, base);
    return abs && !abs.startsWith("mailto:") ? [descriptor ? `${abs} ${descriptor}` : abs] : [];
  });
  return out.length ? out.join(", ") : null;
}

const defined = (o: Record<string, string | null | undefined>) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v != null)) as Record<string, string>;

/** The only HTML budgie shows from another site: structure, links and images, nothing that runs or styles. Idempotent. */
export function sanitizeArticle(html: string, baseUrl: string): string {
  return sanitizeHtml(html, {
    allowedTags: TAGS,
    allowedAttributes: {
      a: ["href", "target", "rel"],
      img: ["src", "srcset", "alt", "width", "height", "loading", "referrerpolicy"],
      th: ["colspan", "rowspan"],
      td: ["colspan", "rowspan"],
    },
    allowedSchemes: ["http", "https", "mailto"],
    allowedSchemesByTag: { img: ["http", "https"] },
    allowProtocolRelative: false,
    transformTags: {
      h1: "h2",
      a: (_tag, a) => ({ tagName: "a", attribs: defined({ href: absolute(a.href, baseUrl), target: "_blank", rel: "noopener noreferrer" }) }),
      img: (_tag, a) => {
        const src = absolute(a["data-src"] || a.src, baseUrl);
        return {
          tagName: "img",
          attribs: defined({
            src: src?.startsWith("mailto:") ? null : src,
            srcset: absoluteSrcset(a["data-srcset"] || a.srcset, baseUrl),
            alt: a.alt, width: a.width, height: a.height, loading: "lazy", referrerpolicy: "no-referrer",
          }),
        };
      },
    },
    exclusiveFilter: (frame) => frame.tag === "img" && !frame.attribs.src,
  });
}

/**
 * Sanitized HTML worth reading, or null with the reason: `missing` (why the adapter had no HTML, default "no article found")
 * or "too short: N words".
 */
export function readerResult(html: string | null, baseUrl: string, missing?: string | null): { html: string | null; reason: string | null } {
  if (!html) return { html: null, reason: missing || "no article found" };
  const clean = sanitizeArticle(html, baseUrl);
  const words = wordCount(htmlToText(clean));
  return words >= READER_MIN_WORDS ? { html: clean, reason: null } : { html: null, reason: `too short: ${words} word${words === 1 ? "" : "s"}` };
}

/** Sanitized HTML worth reading, or null when there is none or it is too short. */
export const readerHtml = (html: string | null, baseUrl: string): string | null => readerResult(html, baseUrl).html;

export type Readability = { kind: string; is_teaser: boolean; content_html: string | null };

/** The one rule for "Read on budgie". `readableSql` is the same rule in SQL. */
export const isReadable = (item: Readability) => item.kind === "article" && !item.is_teaser && item.content_html !== null;

export const readableSql = (db: Db, alias = "i") =>
  db`(${db(alias)}.kind = 'article' AND NOT ${db(alias)}.is_teaser AND ${db(alias)}.content_html IS NOT NULL)`;

export const readerPath = (itemId: number) => `/read/${itemId}`;

export type ReaderFailure = { id: number; title: string; url: string; checkedAt: Date; reason: string | null };
export type Coverage = { readable: number; checked: number; failing: ReaderFailure[] };

/**
 * Per source: of its newest `window` articles (not teasers) that ingest or the backfill checked for HTML, how many are readable,
 * and which aren't (newest first). Items from before the reader were never checked and don't count. Sources with nothing
 * checked are absent.
 */
export async function readerCoverage(db: Db, window = 20): Promise<Map<number, Coverage>> {
  const rows = await db<{ source_id: number; id: number; title: string; url: string; html_checked_at: Date; html_reason: string | null; readable: boolean }[]>`
    SELECT source_id, id, title, url, html_checked_at, html_reason, readable FROM (
      SELECT x.source_id, i.id, i.title, i.url, i.html_checked_at, i.html_reason, i.content_html IS NOT NULL AS readable,
        row_number() OVER (PARTITION BY x.source_id ORDER BY i.first_seen_at DESC, i.id DESC) AS n
      FROM item_sources x JOIN items i ON i.id = x.item_id
      WHERE i.kind = 'article' AND NOT i.is_teaser AND i.html_checked_at IS NOT NULL
    ) recent
    WHERE n <= ${window} ORDER BY source_id, n`;
  const out = new Map<number, Coverage>();
  for (const r of rows) {
    const c = out.get(r.source_id) ?? { readable: 0, checked: 0, failing: [] };
    c.checked++;
    if (r.readable) c.readable++;
    else c.failing.push({ id: r.id, title: r.title, url: r.url, checkedAt: r.html_checked_at, reason: r.html_reason });
    out.set(r.source_id, c);
  }
  return out;
}

export type ReaderItem = {
  id: number;
  url: string;
  title: string;
  author: string | null;
  source: string;
  publishedAt: Date | null;
  length: string;
  readable: boolean;
  contentHtml: string | null;
  impressionId: number | null;
  thumb: "up" | "down" | null;
};

/** An item as the reader shows it. Thumbs go on its latest impression; an item never in an issue has none. */
export async function readerItem(db: Db, itemId: number): Promise<ReaderItem | null> {
  const [r] = await db`
    SELECT i.id, i.url, i.title, i.author, i.published_at, i.kind, i.word_count, i.media, i.content_html, ${readableSql(db)} AS readable,
      m.id AS impression_id, coalesce(fs.title, s1.title, i.site_domain) AS source
    FROM items i
    LEFT JOIN LATERAL (SELECT id, features FROM impressions WHERE item_id = i.id ORDER BY issue_id DESC, id DESC LIMIT 1) m ON true
    LEFT JOIN sources fs ON fs.id = (m.features->>'source_id')::int
    LEFT JOIN LATERAL (SELECT s.title FROM item_sources x JOIN sources s ON s.id = x.source_id
      WHERE x.item_id = i.id ORDER BY x.seen_at LIMIT 1) s1 ON true
    WHERE i.id = ${itemId}`;
  if (!r) return null;
  const thumb = r.impression_id ? ((await latestThumbs(db, [r.id])).get(r.id) ?? null) : null;
  return {
    id: r.id, url: r.url, title: r.title, author: r.author, source: r.source, publishedAt: r.published_at,
    length: lengthLabel(r as { kind: string; word_count: number; media: Media }), readable: r.readable, contentHtml: r.content_html,
    impressionId: r.impression_id, thumb,
  };
}
