import sanitizeHtml from "sanitize-html";
import type { Db } from "./db";
import { htmlToText, wordCount } from "./ingest/extract";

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

/** "a.jpg 1x, b.jpg 2x" with each URL made absolute; candidates that can't be resolved are dropped. */
function absoluteSrcset(srcset: string | undefined, base: string): string | null {
  const out = (srcset ?? "").split(",").map((c) => c.trim().split(/\s+/)).flatMap(([url, ...rest]) => {
    const abs = absolute(url, base);
    return abs && !abs.startsWith("mailto:") ? [[abs, ...rest].join(" ")] : [];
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

/** Sanitized HTML worth reading, or null when there is none or it is too short. */
export function readerHtml(html: string | null, baseUrl: string): string | null {
  if (!html) return null;
  const clean = sanitizeArticle(html, baseUrl);
  return wordCount(htmlToText(clean)) >= READER_MIN_WORDS ? clean : null;
}

export type Readability = { kind: string; is_teaser: boolean; content_html: string | null };

/** The one rule for "Read on budgie". `readableSql` is the same rule in SQL. */
export const isReadable = (item: Readability) => item.kind === "article" && !item.is_teaser && item.content_html !== null;

export const readableSql = (db: Db, alias = "i") =>
  db`(${db(alias)}.kind = 'article' AND NOT ${db(alias)}.is_teaser AND ${db(alias)}.content_html IS NOT NULL)`;

export const readerPath = (itemId: number) => `/read/${itemId}`;
