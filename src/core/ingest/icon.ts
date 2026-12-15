import { absoluteHttpUrl, parseDocument } from "./extract";
import type { PoliteClient } from "./http";

// Largest side from `sizes` ("16x16 32x32"); "any" and SVG scale to any size.
function size(link: Element): number {
  const sizes = (link.getAttribute("sizes") ?? "").toLowerCase();
  if (sizes === "any" || link.getAttribute("type") === "image/svg+xml" || /\.svg(\?|$)/i.test(link.getAttribute("href") ?? "")) return 1e4;
  return Math.max(0, ...[...sizes.matchAll(/(\d+)x(\d+)/g)].map((m) => Math.max(+m[1], +m[2])));
}

async function probe(url: string, client: PoliteClient): Promise<string | null> {
  try {
    const r = await client.get(url);
    const type = r.headers.get("content-type") ?? "";
    return r.status < 300 && r.bytes.length && /^(image\/|application\/octet-stream)/.test(type) ? url : null;
  } catch {
    return null;
  }
}

/**
 * The site icon for the site `siteUrl` is on. From the homepage: the largest touch icon, else the largest declared icon.
 * Without one (or a blocked homepage): `/apple-touch-icon.png`, then `/favicon.ico`, if they are images. Never throws.
 */
export async function findIcon(siteUrl: string, client: PoliteClient): Promise<string | null> {
  let origin: string;
  try {
    origin = new URL(siteUrl).origin;
  } catch {
    return null;
  }
  try {
    const r = await client.get(`${origin}/`);
    const base = r.url || `${origin}/`;
    if (r.status < 400) {
      origin = new URL(base).origin;
      const links = [...parseDocument(r.text).querySelectorAll("link[rel][href]")];
      const rels = (l: Element) => (l.getAttribute("rel") ?? "").toLowerCase().split(/\s+/);
      const touch = links.filter((l) => rels(l).some((t) => t.startsWith("apple-touch-icon")));
      const icons = links.filter((l) => rels(l).includes("icon"));
      for (const group of [touch, icons]) {
        const best = group.sort((a, b) => size(b) - size(a))[0];
        const href = absoluteHttpUrl(best?.getAttribute("href"), base);
        if (href) return href;
      }
    }
  } catch {}
  return (await probe(`${origin}/apple-touch-icon.png`, client)) ?? (await probe(`${origin}/favicon.ico`, client));
}
