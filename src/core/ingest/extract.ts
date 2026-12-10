import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import { FetchError, type PoliteClient, raiseForStatus } from "./http";

const TEASER_MARKERS = ['"audience":"only_paid"', 'class="paywall', "Member-only story"];
const DATE_META = ["article:published_time", "og:article:published_time", "datePublished"];
const BLOCKS = "p,div,li,h1,h2,h3,h4,h5,h6,blockquote,pre,tr,section,article,br";

export type Extracted = {
  title: string | null;
  author: string | null;
  publishedAt: Date | null;
  text: string;
  canonicalLink: string | null;
  isTeaser: boolean;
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
    const names = list.map((x) => (typeof x === "string" ? x : (x as { name?: string })?.name)).filter(Boolean);
    if (names.length) return names.join(", ");
  }
  return null;
}

const meta = (doc: Document, name: string) =>
  doc.querySelector(`meta[property="${name}"],meta[name="${name}"],meta[itemprop="${name}"]`)?.getAttribute("content")?.trim() || null;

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
  if (!published) published = parseDatetime(article?.publishedTime);
  const author = ldAuthor(ld) || (metaAuthor && !/^https?:/.test(metaAuthor) ? metaAuthor : null) || article?.byline?.trim() || null;
  return { title, author, publishedAt: published, text, canonicalLink, isTeaser: looksLikeTeaser(html, text) };
}

export async function fetchAndExtract(url: string, client: PoliteClient): Promise<[string, Extracted]> {
  const r = raiseForStatus(await client.get(url));
  return [r.url, extractPage(r.text, r.url)];
}

export { FetchError };
