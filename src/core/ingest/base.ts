import type { Media } from "../posts";
import type { PoliteClient } from "./http";

export const FIRST_RUN_LIMIT = 5;

export type RawItem = {
  url: string;
  title: string;
  author: string | null;
  publishedAt: Date | null;
  text: string;
  /** Article HTML for the reader. `null` = not readable in budgie. A new adapter also needs a case in `contract.test.ts`. */
  html: string | null;
  /** Why `html` is null when the adapter knows ("HTTP 404"); storage defaults to "no article found". */
  htmlReason?: string | null;
  canonicalLink?: string | null;
  isTeaser?: boolean;
  kind?: "article" | "video" | "podcast";
  media?: Media;
  /** A preview picture (absolute URL), saved as `media.image_url`. */
  image?: string | null;
};

// `config` and `state` are stored as JSON on the source row, in the Python app's key names.
export type SourceConfig = {
  adapter: string;
  configKey: string;
  config: Record<string, unknown>;
  title: string;
  siteDomain: string;
  previewTitles: string[];
};

export type FetchResult = {
  items: RawItem[];
  state: Record<string, unknown>;
  /** The source's own logo (absolute), when the feed names one; then no homepage lookup is needed. */
  icon?: string;
};
export type Options = Record<string, unknown>;

export interface Adapter {
  name: string;
  discover(url: string, client: PoliteClient, options?: Options): Promise<SourceConfig | null>;
  fetch(config: Record<string, unknown>, state: Record<string, unknown>, client: PoliteClient): Promise<FetchResult>;
  /** True when `url` is this adapter's alone: if it finds nothing, discovery stops there. */
  owns?(url: string): boolean;
}

/** Keeps the last `cap` unique values, oldest dropped first. */
export function capSeen(seen: string[], cap: number): string[] {
  return [...new Set(seen)].slice(-cap);
}

/** Tries each adapter in order; the first one that can read `url` wins, or the first that owns it ends the search. */
export async function discoverSource(url: string, client: PoliteClient, adapters: Adapter[], options?: Options) {
  for (const a of adapters) {
    const found = await a.discover(url, client, options);
    if (found || a.owns?.(url)) return found;
  }
  return null;
}
