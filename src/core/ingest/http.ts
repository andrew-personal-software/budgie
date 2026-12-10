import robotsParser from "robots-parser";

const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const BROWSER_ACCEPT = "text/html,application/xhtml+xml,application/xml;q=0.9,application/rss+xml,application/atom+xml,*/*;q=0.8";

/** Any failed fetch: network error, timeout, a status from raiseForStatus, or robots.txt. */
export class FetchError extends Error {}
export class RobotsDisallowed extends FetchError {}

export type Resp = { status: number; url: string; headers: Headers; bytes: Uint8Array; text: string };

export function raiseForStatus(r: Resp): Resp {
  if (r.status >= 400) throw new FetchError(`HTTP ${r.status} for ${r.url}`);
  return r;
}

type Robots = { isAllowed(url: string, ua?: string): boolean | undefined } | null;
export type ClientOptions = { fetch?: typeof fetch; minIntervalMs?: number; timeoutMs?: number; sleep?: (ms: number) => Promise<void> };

/** Sends a browser UA, obeys robots.txt, and spaces requests to one host by `minIntervalMs`. */
export class PoliteClient {
  private last = new Map<string, number>();
  private robots = new Map<string, Promise<Robots>>();
  private fetch: typeof fetch;
  private minIntervalMs: number;
  private timeoutMs: number;
  private sleep: (ms: number) => Promise<void>;

  constructor(o: ClientOptions = {}) {
    this.fetch = o.fetch ?? fetch;
    this.minIntervalMs = o.minIntervalMs ?? 1000;
    this.timeoutMs = o.timeoutMs ?? 20_000;
    this.sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  private async raw(url: string, headers?: Record<string, string>): Promise<Resp> {
    let resp: Response;
    try {
      resp = await this.fetch(url, {
        headers: { "User-Agent": BROWSER_UA, Accept: BROWSER_ACCEPT, ...headers },
        redirect: "follow",
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (e) {
      throw new FetchError(`${url}: ${e instanceof Error ? e.message : e}`);
    }
    const bytes = new Uint8Array(await resp.arrayBuffer());
    return { status: resp.status, url: resp.url || url, headers: resp.headers, bytes, text: new TextDecoder().decode(bytes) };
  }

  private robotsFor(origin: string): Promise<Robots> {
    if (!this.robots.has(origin)) {
      const url = `${origin}/robots.txt`;
      this.robots.set(origin, this.raw(url).then(
        (r) => (r.status === 200 ? robotsParser(url, r.text) : null),
        () => null,
      ));
    }
    return this.robots.get(origin)!;
  }

  private async throttle(host: string): Promise<void> {
    const last = this.last.get(host);
    if (last !== undefined) {
      const wait = this.minIntervalMs - (Date.now() - last);
      if (wait > 0) await this.sleep(wait);
    }
    this.last.set(host, Date.now());
  }

  async get(url: string, headers?: Record<string, string>): Promise<Resp> {
    const u = new URL(url);
    const robots = await this.robotsFor(u.origin);
    if (robots && robots.isAllowed(url, "*") === false) throw new RobotsDisallowed(url);
    await this.throttle(u.hostname.toLowerCase());
    return this.raw(url, headers);
  }
}
