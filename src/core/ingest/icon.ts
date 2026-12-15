import { absoluteHttpUrl, parseDocument } from "./extract";
import type { PoliteClient } from "./http";

// A measured icon this big is sharp in the preview square: stop looking.
const GOOD = 256;
// At most this many icon files are downloaded per lookup (once every 30 days per source).
const MAX_TRIES = 8;
// Apple's touch icon is 180px when a page doesn't say.
const TOUCH_DEFAULT = 180;

type Candidate = { url: string; declared: number };

const be16 = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1];
const le16 = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8);
const le24 = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
const ascii = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));
const JPEG_SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

/** The largest side in pixels of a PNG, ICO (its biggest entry), GIF, JPEG or WebP; Infinity for SVG; null when unknown. */
export function imageSize(b: Uint8Array, type = ""): number | null {
  if (b.length >= 24 && b[0] === 0x89 && ascii(b, 1, 3) === "PNG") {
    const v = new DataView(b.buffer, b.byteOffset);
    return Math.max(v.getUint32(16), v.getUint32(20));
  }
  if (b.length >= 6 && b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0) {
    let best = 0;
    for (let i = 0; i < le16(b, 4) && 6 + 16 * i + 1 < b.length; i++) best = Math.max(best, b[6 + 16 * i] || 256, b[7 + 16 * i] || 256);
    return best || null;
  }
  if (b.length >= 10 && ascii(b, 0, 4) === "GIF8") return Math.max(le16(b, 6), le16(b, 8));
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 8 < b.length && b[i] === 0xff; i += 2 + be16(b, i + 2)) {
      if (JPEG_SOF.has(b[i + 1])) return Math.max(be16(b, i + 5), be16(b, i + 7));
    }
    return null;
  }
  if (b.length >= 30 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") {
    const chunk = ascii(b, 12, 4);
    if (chunk === "VP8X") return Math.max(le24(b, 24), le24(b, 27)) + 1;
    if (chunk === "VP8 ") return Math.max(le16(b, 26) & 0x3fff, le16(b, 28) & 0x3fff);
    if (chunk === "VP8L") return 1 + Math.max(((b[22] & 0x3f) << 8) | b[21], ((b[24] & 0xf) << 10) | (b[23] << 2) | ((b[22] & 0xc0) >> 6));
    return null;
  }
  if (type.includes("svg") || /^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(ascii(b, 0, Math.min(b.length, 200)))) return Infinity;
  return null;
}

// Largest side a page claims ("16x16 32x32"); "any" and SVG scale to any size.
function declared(sizes: string | null | undefined, type: string | null | undefined, href: string | null | undefined): number {
  const s = (sizes ?? "").toLowerCase();
  if (s === "any" || type === "image/svg+xml" || /\.svg(\?|$)/i.test(href ?? "")) return 1e4;
  return Math.max(0, ...[...s.matchAll(/(\d+)x(\d+)/g)].map((m) => Math.max(+m[1], +m[2])));
}

/** The web app manifest's icons, resolved against the manifest. Monochrome-only icons (one-color masks) are left out. */
async function manifestIcons(url: string, client: PoliteClient): Promise<Candidate[]> {
  try {
    const r = await client.get(url);
    if (r.status >= 300) return [];
    const icons = (JSON.parse(r.text) as { icons?: { src?: string; sizes?: string; type?: string; purpose?: string }[] }).icons ?? [];
    return icons.flatMap((i) => {
      const purpose = (i.purpose ?? "any").split(/\s+/);
      const src = absoluteHttpUrl(i.src, r.url || url);
      return src && (purpose.includes("any") || purpose.includes("maskable")) ? [{ url: src, declared: declared(i.sizes, i.type, i.src) }] : [];
    });
  } catch {
    return [];
  }
}

/** Downloads an icon: its largest side, -1 for an image of an unknown format, null when it is missing or not an image. */
async function measure(url: string, client: PoliteClient): Promise<number | null> {
  try {
    const r = await client.get(url);
    const type = r.headers.get("content-type") ?? "";
    if (r.status >= 300 || !r.bytes.length || !/^(image\/|application\/octet-stream)/.test(type)) return null;
    return imageSize(r.bytes, type) ?? -1;
  } catch {
    return null;
  }
}

/**
 * The sharpest icon for the site `siteUrl` is on. Candidates: the homepage's touch icons and icons, its web app manifest's
 * icons, `/apple-touch-icon.png` and `/favicon.ico`. Each is downloaded and measured, biggest claimed first, and the biggest
 * real file wins; it stops at one of 256px or more. Missing files and non-images are skipped. Never throws.
 */
export async function findIcon(siteUrl: string, client: PoliteClient): Promise<string | null> {
  let origin: string;
  try {
    origin = new URL(siteUrl).origin;
  } catch {
    return null;
  }
  const found: Candidate[] = [];
  try {
    const r = await client.get(`${origin}/`);
    const base = r.url || `${origin}/`;
    if (r.status < 400) {
      origin = new URL(base).origin;
      for (const l of parseDocument(r.text).querySelectorAll("link[rel][href]")) {
        const rels = (l.getAttribute("rel") ?? "").toLowerCase().split(/\s+/);
        const href = absoluteHttpUrl(l.getAttribute("href"), base);
        if (!href) continue;
        const size = declared(l.getAttribute("sizes"), l.getAttribute("type"), l.getAttribute("href"));
        if (rels.some((t) => t.startsWith("apple-touch-icon"))) found.push({ url: href, declared: size || TOUCH_DEFAULT });
        else if (rels.includes("icon")) found.push({ url: href, declared: size });
        else if (rels.includes("manifest")) found.push(...(await manifestIcons(href, client)));
      }
    }
  } catch {}
  found.push({ url: `${origin}/apple-touch-icon.png`, declared: TOUCH_DEFAULT }, { url: `${origin}/favicon.ico`, declared: 0 });
  const seen = new Set<string>();
  const candidates = found.filter((c) => !seen.has(c.url) && seen.add(c.url)).sort((a, b) => b.declared - a.declared);
  let best: { url: string; size: number } | null = null;
  for (const c of candidates.slice(0, MAX_TRIES)) {
    const size = await measure(c.url, client);
    if (size !== null && (!best || size > best.size)) best = { url: c.url, size };
    if (best && best.size >= GOOD) break;
  }
  return best?.url ?? null;
}
