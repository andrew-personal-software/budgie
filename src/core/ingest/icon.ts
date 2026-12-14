import { absoluteHttpUrl, parseDocument } from "./extract";
import type { PoliteClient } from "./http";

// Best first: a large touch icon, then any declared icon.
const RELS = ["apple-touch-icon", "apple-touch-icon-precomposed", "icon", "shortcut icon"];

/** The site icon for the site `siteUrl` is on: the homepage's declared icon, else `/favicon.ico` if it exists. Never throws. */
export async function findIcon(siteUrl: string, client: PoliteClient): Promise<string | null> {
  let origin: string;
  try {
    origin = new URL(siteUrl).origin;
  } catch {
    return null;
  }
  try {
    const r = await client.get(`${origin}/`);
    if (r.status < 400) {
      const links = [...parseDocument(r.text).querySelectorAll("link[rel][href]")];
      for (const rel of RELS) {
        const link = links.find((l) => (l.getAttribute("rel") ?? "").toLowerCase().trim() === rel);
        const href = absoluteHttpUrl(link?.getAttribute("href"), r.url || `/`);
        if (href) return href;
      }
    }
  } catch {}
  try {
    const r = await client.get(`${origin}/favicon.ico`);
    if (r.status < 400 && r.bytes.length) return `${origin}/favicon.ico`;
  } catch {}
  return null;
}
