import { type Adapter, capSeen, FIRST_RUN_LIMIT, type FetchResult, type Options, type RawItem, type SourceConfig } from "./base";
import { type Extracted, fetchAndExtract, parseDatetime, parseDocument } from "./extract";
import { FetchError, type PoliteClient, raiseForStatus, type Resp } from "./http";
import { domainOf, slugTitle } from "./urls";

const MIN_LINKS = 3;
const SEEN_CAP = 2000;
export const MAX_FETCH_PER_RUN = 20;
const CHROME_TAGS = new Set(["NAV", "HEADER", "FOOTER", "ASIDE", "DIALOG", "MENU"]);
const CHROME_ROLES = new Set(["navigation", "menu", "menubar", "tree", "banner", "contentinfo"]);
const PAGINATION = /\/page\/\d+\/?$/;
const ASSET = /\.(xml|rss|pdf|png|jpe?g|gif|svg|webp|zip)$/i;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_DATE = /(?<![A-Za-z])(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? (\d{1,2}), (\d{4})\b/;
const ISO_DATE = /(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)/;
const MAX_CARD_DEPTH = 8;

export type PostLink = { url: string; text: string; publishedAt: Date | null };

const ancestors = (el: Element) => {
  const out: Element[] = [];
  for (let p = el.parentElement; p; p = p.parentElement) out.push(p);
  return out;
};

/** Site chrome: inside nav/header/footer/menus, unless also inside an <article> card. */
function inChrome(up: Element[]): boolean {
  if (up.some((el) => el.tagName === "ARTICLE")) return false;
  return up.some((el) => CHROME_TAGS.has(el.tagName) || CHROME_ROLES.has((el.getAttribute("role") ?? "").toLowerCase()));
}

const asDir = (path: string) => path.replace(/\/+$/, "") + "/";

/** Text nodes joined by spaces, like lxml's itertext. */
function itertext(el: Node): string {
  const parts: string[] = [];
  const walk = (n: Node) => {
    if (n.nodeType === 3) parts.push(n.textContent ?? "");
    else n.childNodes.forEach(walk);
  };
  walk(el);
  return parts.join(" ").split(/\s+/).filter(Boolean).join(" ");
}

function textDate(text: string): Date | null {
  const m = MONTH_DATE.exec(text);
  if (m) {
    const [y, mo, d] = [Number(m[3]), MONTHS.indexOf(m[1].toLowerCase()), Number(m[2])];
    const date = new Date(Date.UTC(y, mo, d));
    return date.getUTCMonth() === mo && date.getUTCDate() === d ? date : null;
  }
  const iso = ISO_DATE.exec(text);
  return iso ? parseDatetime(iso[0]) : null;
}

/** The date in the post's card: the largest ancestor of `a` that links to no other post, from <time datetime>, then its text. */
function cardDate(a: Element, urlOf: Map<Element, string>): Date | null {
  let card: Element | null = null;
  let el = a.parentElement;
  for (let i = 0; i < MAX_CARD_DEPTH && el; i++) {
    const urls = new Set([...el.querySelectorAll("a")].filter((x) => urlOf.has(x)).map((x) => urlOf.get(x)));
    if (urls.size !== 1 || !urls.has(urlOf.get(a))) break;
    card = el;
    el = el.parentElement;
  }
  if (!card) return null;
  for (const t of card.querySelectorAll("time")) {
    const found = parseDatetime(t.getAttribute("datetime")) ?? textDate(t.textContent ?? "");
    if (found) return found;
  }
  return textDate(itertext(card));
}

/**
 * URL, link text and card date for each post linked from a blog index page, in page order.
 * Drops links in site chrome, to other hosts, to the page itself or its parents, to pagination,
 * and to copies of the index in other locales. If any links sit in <article> cards, only those are kept.
 * `include` is a per-site regex on the link path.
 */
export function postLinks(html: string, listingUrl: string, include?: string | null): PostLink[] {
  const keep = include ? new RegExp(include) : null;
  const doc = parseDocument(html);
  const host = domainOf(listingUrl);
  const listingDir = asDir(new URL(listingUrl).pathname);
  // the same index in another locale or version, e.g. /us/es/blog/engineering/
  const sameIndex = "/" + listingDir.replace(/^\/+|\/+$/g, "").split("/").pop() + "/";
  let entries: { a: Element; url: string; inArticle: boolean }[] = [];
  for (const a of doc.querySelectorAll("a")) {
    const href = a.getAttribute("href");
    const up = ancestors(a);
    if (!href || inChrome(up)) continue;
    let u: URL;
    try {
      u = new URL(href.trim(), listingUrl);
    } catch {
      continue;
    }
    if (!["http:", "https:"].includes(u.protocol) || domainOf(u.href) !== host) continue;
    const path = asDir(u.pathname);
    if (listingDir.startsWith(path) || path.endsWith(sameIndex)) continue;
    if (PAGINATION.test(u.pathname) || ASSET.test(u.pathname)) continue;
    if (keep && !keep.test(u.pathname)) continue;
    entries.push({ a, url: `${u.protocol}//${u.host}${u.pathname}${u.search}`, inArticle: up.some((el) => el.tagName === "ARTICLE") });
  }
  if (entries.some((e) => e.inArticle)) entries = entries.filter((e) => e.inArticle);
  const urlOf = new Map(entries.map((e) => [e.a, e.url]));
  const links = new Map<string, PostLink>();
  for (const { a, url } of entries) {
    const text = (a.textContent ?? "").split(/\s+/).filter(Boolean).join(" ");
    const prev = links.get(url);
    if (!prev) links.set(url, { url, text, publishedAt: cardDate(a, urlOf) });
    else if (!prev.text) prev.text = text;
  }
  return [...links.values()];
}

/** Reads post links from a blog's index page, for blogs with no feed and no usable sitemap. */
export class ListingAdapter implements Adapter {
  name = "listing";

  async discover(url: string, client: PoliteClient, options: Options = {}): Promise<SourceConfig | null> {
    const include = (options.include as string | undefined) ?? null;
    if (include) new RegExp(include); // a bad rule fails the seed, not every ingest run
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return null;
    }
    if (!u.pathname.replace(/\//g, "")) return null;
    let r: Resp;
    try {
      r = await client.get(url);
    } catch (e) {
      if (e instanceof FetchError) return null;
      throw e;
    }
    if (r.status !== 200) return null;
    const links = postLinks(r.text, r.url, include);
    if (links.length < MIN_LINKS) return null;
    const host = domainOf(r.url);
    return {
      adapter: this.name,
      configKey: `listing:${r.url}`,
      config: { listing_url: r.url, ...(include ? { include } : {}) },
      title: `${host}${new URL(r.url).pathname.replace(/\/+$/, "")}`,
      siteDomain: host,
      previewTitles: links.slice(0, 3).map((l) => l.text || slugTitle(l.url)),
    };
  }

  async fetch(config: Record<string, unknown>, state: Record<string, unknown>, client: PoliteClient): Promise<FetchResult> {
    const firstRun = !Object.keys(state).length;
    const r = raiseForStatus(await client.get(config.listing_url as string));
    const links = postLinks(r.text, r.url, config.include as string | undefined);
    const seen = [...((state.seen as string[]) ?? [])];
    const seenSet = new Set(seen);
    const fresh = links.filter((l) => !seenSet.has(l.url));
    let toFetch: PostLink[];
    if (firstRun) {
      toFetch = fresh.slice(0, FIRST_RUN_LIMIT);
      seen.push(...fresh.slice(FIRST_RUN_LIMIT).map((l) => l.url));
    } else {
      toFetch = fresh.slice(0, MAX_FETCH_PER_RUN);
    }
    const items: RawItem[] = [];
    for (const link of toFetch) {
      let finalUrl: string;
      let ex: Extracted;
      try {
        [finalUrl, ex] = await fetchAndExtract(link.url, client);
      } catch (e) {
        if (e instanceof FetchError) continue; // retried next run
        throw e;
      }
      items.push({
        url: finalUrl,
        title: ex.title?.trim() || link.text || slugTitle(link.url),
        author: ex.author,
        publishedAt: link.publishedAt ?? ex.publishedAt, // the card's date beats the page's
        text: ex.text,
        canonicalLink: ex.canonicalLink,
        isTeaser: ex.isTeaser,
      });
      seen.push(link.url);
    }
    return { items, state: { seen: capSeen(seen, SEEN_CAP) } };
  }
}
