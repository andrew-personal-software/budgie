// Whether a post's page will show inside budgie's iframe. Sites opt out with X-Frame-Options or CSP frame-ancestors.

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const TIMEOUT_MS = 3000;
const TTL_MS = 24 * 60 * 60 * 1000;
const cache = new Map<string, { ok: boolean; at: number }>();

/** True when the headers let a page on another site frame this one. Any X-Frame-Options value blocks another site. */
export function framable(headers: Headers): boolean {
  if (headers.get("x-frame-options")) return false;
  // Several CSP headers arrive joined by ", "; each policy must allow it.
  for (const policy of (headers.get("content-security-policy") ?? "").split(",")) {
    const directive = policy.split(";").map((d) => d.trim().toLowerCase()).find((d) => /^frame-ancestors(\s|$)/.test(d));
    if (!directive) continue;
    const sources = directive.split(/\s+/).slice(1);
    if (!sources.some((s) => s === "*" || s === "https:")) return false;
  }
  return true;
}

/**
 * Whether budgie can show `url` in an iframe: https (an http page would be mixed content), a 2xx answer, and headers that
 * allow framing. A failed or slow check says no, so the reader falls back to budgie's own view. Cached for a day per URL.
 */
export async function canEmbed(url: string, o: { fetch?: typeof fetch; now?: number } = {}): Promise<boolean> {
  const now = o.now ?? Date.now();
  const hit = cache.get(url);
  if (hit && now - hit.at < TTL_MS) return hit.ok;
  let ok = false;
  if (url.startsWith("https://")) {
    try {
      const resp = await (o.fetch ?? fetch)(url, {
        headers: { "User-Agent": UA, Accept: "text/html" },
        redirect: "follow",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      ok = resp.ok && framable(resp.headers);
      await resp.body?.cancel(); // only the headers matter
    } catch {
      ok = false;
    }
  }
  cache.set(url, { ok, at: now });
  return ok;
}
