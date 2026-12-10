const TRACKING_PARAMS = new Set(["ref", "source", "fbclid", "gclid", "mc_cid", "mc_eid"]);
const isTracking = (k: string) => TRACKING_PARAMS.has(k.toLowerCase()) || k.toLowerCase().startsWith("utm_");

export function domainOf(url: string): string {
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {}
  return host.startsWith("www.") ? host.slice(4) : host;
}

/** Normalizes a URL so variants of one article share a key. A page's canonical link wins, resolved against `url`. */
export function canonicalizeUrl(url: string, canonicalLink?: string | null): string {
  const u = new URL(canonicalLink ? new URL(canonicalLink.trim(), url.trim()).href : url.trim());
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  const query = [...u.searchParams].filter(([k]) => !isTracking(k));
  const qs = query.length ? "?" + new URLSearchParams(query).toString() : "";
  const path = u.pathname.replace(/\/+$/, "");
  return `${u.protocol}//${host}${u.port ? ":" + u.port : ""}${path}${qs}`;
}

export function normalizeTitle(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}_\s]/gu, "").split(/\s+/).filter(Boolean).join(" ");
}

export function dedupKey(title: string, author: string | null | undefined): string | null {
  if (!author?.trim() || !normalizeTitle(title)) return null;
  return `${normalizeTitle(title)}|${normalizeTitle(author)}`;
}

/** The last path segment as words: a title for a post we could not read. */
export function slugTitle(url: string): string {
  let slug = "";
  try {
    slug = new URL(url).pathname.replace(/\/+$/, "").split("/").pop() ?? "";
  } catch {}
  return slug.replace(/[-_]/g, " ").trim() || url;
}
