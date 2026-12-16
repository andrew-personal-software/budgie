import { isProbablyReaderable, Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import { FetchError, type PoliteClient, raiseForStatus } from "./http";

const TEASER_MARKERS = ['"audience":"only_paid"', 'class="paywall', "Member-only story"];
const DATE_META = ["article:published_time", "og:article:published_time", "datePublished", "date", "dc.date", "DC.date.issued", "pubdate", "publish-date", "parsely-pub-date", "sailthru.date"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_DATE = /(?<![A-Za-z])(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? (\d{1,2}), (\d{4})\b/;
const ISO_DATE = /(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)/;
const URL_DATE = /\/(20\d{2})[/-](\d{2})[/-](\d{2})[/-]/;
const BLOCKS = "p,div,li,h1,h2,h3,h4,h5,h6,blockquote,pre,tr,section,article,br";

export type Extracted = {
  title: string | null;
  author: string | null;
  publishedAt: Date | null;
  text: string;
  /** Readability's article HTML; null when it found no article (the body fallback is fine for `text`, not for reading). */
  html: string | null;
  htmlReason: string | null;
  canonicalLink: string | null;
  isTeaser: boolean;
  /** The page's share picture (`og:image`, `twitter:image`), absolute; null without one. */
  image: string | null;
};

export const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

export const looksLikeTeaser = (html: string, text: string) => TEASER_MARKERS.some((m) => html.includes(m)) && wordCount(text) < 600;

const ISO = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)?(Z|[+-]\d{2}:?\d{2})?$/i;

/** ISO date or datetime → Date. Naive values are taken as UTC. */
export function parseDatetime(value: string | null | undefined): Date | null {
  const v = value?.trim();
  if (!v) return null;
  const m = ISO.exec(v);
  if (!m) return null;
  const d = new Date(m[1] ? v.replace(" ", "T") : v.length === 10 ? `${v}T00:00:00Z` : `${v.replace(" ", "T")}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** A date written in text: "Oct 2, 2026", "October 2, 2026" or "2026-10-02". */
export function textDate(text: string): Date | null {
  const m = MONTH_DATE.exec(text);
  if (m) {
    const [y, mo, d] = [Number(m[3]), MONTHS.indexOf(m[1].toLowerCase()), Number(m[2])];
    const date = new Date(Date.UTC(y, mo, d));
    return date.getUTCMonth() === mo && date.getUTCDate() === d ? date : null;
  }
  const iso = ISO_DATE.exec(text);
  return iso ? parseDatetime(iso[0]) : null;
}

/** "A, B and C (Title) <a@b.c>" → "A; B; C": people joined the way the Python app stored them. */
export function cleanAuthors(names: string[]): string | null {
  const out = names
    .flatMap((n) => n.replace(/<[^>]*>|\([^)]*\)/g, " ").split(/\s*(?:[,;&|]|\band\b)\s*/))
    .map((n) => n.split(/\s+/).filter(Boolean).join(" "))
    .filter((n) => n && !n.startsWith("#")); // "#ai · #games" is a tag line, not a byline
  return out.length ? [...new Set(out)].join("; ") : null;
}

export function parseDocument(html: string) {
  return parseHTML(html.includes("<html") ? html : `<!doctype html><html><body>${html}</body></html>`).document;
}

/** Visible text of an HTML fragment, one line per block. */
export function htmlToText(html: string): string {
  if (!html.trim()) return "";
  const doc = parseDocument(html);
  doc.querySelectorAll("script,style,noscript").forEach((el) => el.remove());
  doc.querySelectorAll(BLOCKS).forEach((el) => el.append(doc.createTextNode("\n")));
  return (doc.body?.textContent ?? "").split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
}

function jsonLd(doc: Document): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const v = JSON.parse(s.textContent ?? "");
      const list = Array.isArray(v) ? v : Array.isArray(v?.["@graph"]) ? v["@graph"] : [v];
      out.push(...list.filter((x: unknown) => x && typeof x === "object"));
    } catch {}
  }
  return out;
}

function ldAuthor(nodes: Record<string, unknown>[]): string | null {
  for (const n of nodes) {
    const a = n.author;
    const list = Array.isArray(a) ? a : a ? [a] : [];
    // An Organization is the publisher, not a writer: the page would read "Anthropic, Anthropic".
    const people = list.filter((x) => !(x && typeof x === "object" && (x as { "@type"?: string })["@type"] === "Organization"));
    const names = people.map((x) => (typeof x === "string" ? x : (x as { name?: string })?.name)).filter((x): x is string => !!x);
    if (names.length) return cleanAuthors(names);
  }
  return null;
}

/** A date the page shows: <time datetime>, then an element whose class says "date", then /YYYY/MM/DD/ in the URL. */
function shownDate(doc: Document, url: string): Date | null {
  const scope = doc.querySelector("article") ?? doc;
  for (const t of [...scope.querySelectorAll("time"), ...doc.querySelectorAll("time")]) {
    const d = parseDatetime(t.getAttribute("datetime")) ?? textDate(t.textContent ?? "");
    if (d) return d;
  }
  for (const el of doc.querySelectorAll('[class*="date" i]')) {
    const d = textDate((el.textContent ?? "").slice(0, 80));
    if (d) return d;
  }
  const m = URL_DATE.exec(url);
  return m ? parseDatetime(`${m[1]}-${m[2]}-${m[3]}`) : null;
}

const meta = (doc: Document, name: string) =>
  doc.querySelector(`meta[property="${name}"],meta[name="${name}"],meta[itemprop="${name}"]`)?.getAttribute("content")?.trim() || null;

/** `value` resolved against `base`, only when it is an http(s) URL. */
export function absoluteHttpUrl(value: string | null | undefined, base: string): string | null {
  if (!value?.trim()) return null;
  try {
    const u = new URL(value.trim(), base);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

// Feed tracking pixels: Medium, WordPress.com, FeedBurner.
const PIXEL = /\/_\/stat\?|pixel\.wp\.com|feedburner\.com\/~r\/|\/~ff\//;
const tiny = (v: string | null) => v !== null && Number(v) <= 1;

/** The first real `<img>` in an HTML fragment (no tracking pixels), absolute; null without one. */
export function firstImage(html: string | null, base: string): string | null {
  if (!html) return null;
  for (const img of parseDocument(html).querySelectorAll("img[src]")) {
    const src = img.getAttribute("src")!;
    if (PIXEL.test(src) || tiny(img.getAttribute("width")) || tiny(img.getAttribute("height"))) continue;
    const url = absoluteHttpUrl(src, base);
    if (url) return url;
  }
  return null;
}

const squash = (s: string) => s.replace(/\s+/g, " ").trim();
const LEAD_MIN_WORDS = 8;

/**
 * The page's own summary (JSON-LD, og: or meta description) where the page shows it as a note or dek outside the article
 * Readability found: the smallest element whose whole text is that summary. Null when the article has it, or nothing matches.
 */
function leadIn(doc: Document, ld: Record<string, unknown>[], articleText: string): string | null {
  const said = [...ld.map((n) => n.description), meta(doc, "og:description"), meta(doc, "description")]
    .filter((d): d is string => typeof d === "string" && wordCount(d) >= LEAD_MIN_WORDS).map(squash);
  const have = squash(articleText);
  const wanted = [...new Set(said)].filter((d) => !have.includes(d));
  if (!wanted.length) return null;
  const visible = doc.body?.cloneNode(true) as HTMLElement | undefined;
  visible?.querySelectorAll("script,style,noscript,template").forEach((el) => el.remove());
  const matches = [...(visible?.querySelectorAll("p,div,section,aside,blockquote,header") ?? [])]
    .filter((el) => wanted.includes(squash(el.textContent ?? "")));
  const el = matches.at(-1); // document order puts the innermost last
  return el ? (el.tagName === "P" ? el.outerHTML : `<p>${el.innerHTML}</p>`) : null;
}

/** Title, author, date, main text and canonical link of an article page. Never guesses a date. */
export function extractPage(html: string, url: string): Extracted {
  const doc = parseDocument(html);
  const canonicalLink = doc.querySelector('link[rel="canonical"]')?.getAttribute("href") ?? null;
  const ld = jsonLd(doc);
  let published: Date | null = null;
  for (const name of DATE_META) if (!published) published = parseDatetime(meta(doc, name));
  for (const n of ld) if (!published) published = parseDatetime(n.datePublished as string);
  const metaAuthor = meta(doc, "author");
  let article: ReturnType<Readability<string>["parse"]> = null;
  try {
    const copy = parseDocument(html);
    Object.defineProperty(copy, "documentURI", { value: url });
    article = new Readability(copy as unknown as Document).parse();
  } catch {}
  const text = article?.content ? htmlToText(article.content) : htmlToText(doc.body?.innerHTML ?? "");
  const title = meta(doc, "og:title") || article?.title?.trim() || doc.querySelector("title")?.textContent?.trim() || null;
  if (!published) published = parseDatetime(article?.publishedTime) ?? shownDate(doc, url);
  const author = ldAuthor(ld) || (metaAuthor && !/^https?:/.test(metaAuthor) ? cleanAuthors([metaAuthor]) : null) || cleanAuthors([article?.byline ?? ""]);
  const readable = !!article?.content && isProbablyReaderable(doc as unknown as Document);
  const lead = readable ? leadIn(doc, ld, text) : null;
  return { title, author, publishedAt: published, text, html: readable ? (lead ?? "") + (article?.content ?? "") : null, htmlReason: readable ? null : "no article found", canonicalLink, isTeaser: looksLikeTeaser(html, text),
    image: absoluteHttpUrl(meta(doc, "og:image") || meta(doc, "og:image:url") || meta(doc, "twitter:image"), url) };
}

export async function fetchAndExtract(url: string, client: PoliteClient): Promise<[string, Extracted]> {
  const r = raiseForStatus(await client.get(url));
  return [r.url, extractPage(r.text, r.url)];
}

export { FetchError };
