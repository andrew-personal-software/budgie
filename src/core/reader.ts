import sanitizeHtml from "sanitize-html";
import type { Db } from "./db";
import { latestThumbs } from "./feedback";
import { htmlToText, parseDocument, wordCount } from "./ingest/extract";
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

// What a heading's permalink or a footnote's back-link shows when it isn't an icon: Hugo's "#", Sphinx's "¶", "§", "🔗", "↩".
const ANCHOR_MARK = /^[\s#¶§🔗↩↑︎️]*$/u;

/** A link to a `#fragment` of the page itself. Budgie keeps no ids, so it would only open the original in a new tab. */
function isSelfLink(href: string | undefined, base: string): boolean {
  if (!href?.trim()) return false;
  if (href.trim().startsWith("#")) return true;
  try {
    const u = new URL(href.trim(), base);
    const b = new URL(base);
    return !!u.hash && u.origin === b.origin && u.pathname.replace(/\/$/, "") === b.pathname.replace(/\/$/, "") && u.search === b.search;
  } catch {
    return false;
  }
}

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
      // A self-link loses its attributes: a bare "#" is then dropped below, and the rest unwrapped after sanitizing.
      a: (_tag, a) => isSelfLink(a.href, baseUrl)
        ? { tagName: "a", attribs: {} }
        : { tagName: "a", attribs: defined({ href: absolute(a.href, baseUrl), target: "_blank", rel: "noopener noreferrer" }) },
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
    exclusiveFilter: (frame) => (frame.tag === "img" && !frame.attribs.src) || (frame.tag === "a" && !frame.attribs.href && ANCHOR_MARK.test(frame.text)),
  }).replace(/<a>([\s\S]*?)<\/a>/g, "$1"); // only a self-link is a bare <a>, and links don't nest
}

/**
 * What stays the same across an image's resized copies: the file name, without size suffixes (WordPress "-1024x768", Kirby
 * "-1600x900-crop-sharpen50", "@2x"). Proxies that wrap the real URL are unwrapped first: Substack's /image/fetch/…/https%3A…,
 * Next's ?url=, Astro's ?href=, Uber's /srcb64=<base64>.
 */
export function imageKey(raw: string, base?: string): string | null {
  let u: URL;
  let path: string;
  try {
    u = new URL(raw, base);
    path = decodeURIComponent(u.pathname);
  } catch {
    return null;
  }
  for (const name of ["url", "href", "src", "image"]) {
    const inner = u.searchParams.get(name);
    if (inner && /^(https?:\/\/|\/)/.test(inner)) return imageKey(inner, u.href);
  }
  const b64 = /\/srcb64=([\w-]+)/.exec(u.pathname);
  if (b64) return imageKey(Buffer.from(b64[1], "base64url").toString("utf8"), u.href);
  const nested = /https?:\/\/.+$/.exec(path);
  if (nested) return imageKey(nested[0]);
  const file = path.split("/").filter(Boolean).pop();
  return file ? file.toLowerCase().replace(/(-\d+x\d*(-[a-z]+\d*)*|@\dx|-scaled)(?=\.\w+$)/, "") : null;
}

/** The page's share picture to show above the article, unless the article already shows it (any size). */
export function heroImage(imageUrl: string | null, html: string | null, baseUrl: string): string | null {
  if (!imageUrl) return null;
  const key = imageKey(imageUrl);
  if (!key || !html) return imageUrl;
  const doc = parseDocument(html);
  for (const img of doc.querySelectorAll("img")) {
    const urls = [img.getAttribute("src"), img.getAttribute("data-src"), ...parseSrcset(img.getAttribute("srcset") ?? "").map(([u]) => u)];
    if (urls.some((u) => u && imageKey(u, baseUrl) === key)) return null;
  }
  return imageUrl;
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
  readable: boolean;
  contentHtml: string | null;
  /** The share picture to show above the article: not one the article shows, and not one another post shares (a site logo). */
  hero: string | null;
  impressionId: number | null;
  thumb: "up" | "down" | null;
};

/** An item as the reader shows it. Thumbs go on its latest impression; an item never in an issue has none. */
export async function readerItem(db: Db, itemId: number): Promise<ReaderItem | null> {
  const [r] = await db`
    SELECT i.id, i.url, i.title, i.author, i.published_at, i.kind, i.word_count, i.media, i.content_html, ${readableSql(db)} AS readable,
      i.media->>'image_url' AS image_url,
      EXISTS (SELECT 1 FROM items j WHERE j.id <> i.id AND j.media->>'image_url' = i.media->>'image_url') AS image_shared,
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
    readable: r.readable, contentHtml: r.content_html,
    hero: r.image_shared ? null : heroImage(r.image_url, r.content_html, r.url),
    impressionId: r.impression_id, thumb,
  };
}
