// Client for the inference service (TASK-14 on Modal, or llama-server on the laptop): OpenAI-compatible chat
// completions plus /wake and /health. On Modal, proxy auth needs the Modal-Key and Modal-Secret headers.

export type InferenceConfig = {
  url: string;
  key?: string;
  secret?: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
};

const REQUEST_TIMEOUT_MS = 300_000;
const ATTEMPTS = 3;
const RETRY_MS = 2000;

export class Inference {
  private base: string;
  private headers: Record<string, string>;
  private fetch: typeof fetch;
  sleep: (ms: number) => Promise<void>;
  now: () => number;

  constructor(cfg: InferenceConfig) {
    this.base = cfg.url.replace(/\/+$/, "");
    this.headers = { "content-type": "application/json", ...(cfg.key && cfg.secret ? { "Modal-Key": cfg.key, "Modal-Secret": cfg.secret } : {}) };
    this.fetch = cfg.fetch ?? fetch;
    this.sleep = cfg.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.now = cfg.now ?? Date.now;
  }

  /** From INFERENCE_URL, INFERENCE_KEY and INFERENCE_SECRET (key and secret are empty for the laptop llama-server). */
  static fromEnv(env = process.env): Inference {
    if (!env.INFERENCE_URL) throw new Error("INFERENCE_URL must be set");
    return new Inference({ url: env.INFERENCE_URL, key: env.INFERENCE_KEY, secret: env.INFERENCE_SECRET });
  }

  private call(path: string, init: RequestInit = {}) {
    return this.fetch(this.base + path, { ...init, headers: this.headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  }

  /** Starts a cold service. A 404 means the server has no wake route (llama-server): it is already up. */
  async wake(): Promise<void> {
    const r = await this.call("/wake", { method: "POST" });
    if (!r.ok && r.status !== 404) throw new Error(`POST /wake: HTTP ${r.status}`);
  }

  /** True when GET /health is 200 (Modal says "ready", llama-server says "ok"). */
  async ready(): Promise<boolean> {
    try {
      return (await this.call("/health")).ok;
    } catch {
      return false;
    }
  }

  /** Polls /health every `everyMs` until it is ready or `forMs` passes. */
  async waitReady(everyMs = 5000, forMs = 240_000): Promise<boolean> {
    const end = this.now() + forMs;
    for (;;) {
      if (await this.ready()) return true;
      if (this.now() + everyMs > end) return false;
      await this.sleep(everyMs);
    }
  }

  /** One chat completion; returns the message content parsed as JSON. Tries 3 times. */
  async json<T>(body: object): Promise<T> {
    let err: unknown;
    for (let i = 0; i < ATTEMPTS; i++) {
      try {
        const r = await this.call("/v1/chat/completions", { method: "POST", body: JSON.stringify(body) });
        if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
        const out = (await r.json()) as { choices: { message: { content: string } }[] };
        return JSON.parse(out.choices[0].message.content) as T;
      } catch (e) {
        err = e;
        if (i < ATTEMPTS - 1) await this.sleep(RETRY_MS);
      }
    }
    throw err;
  }
}

/** Runs `fn` over `xs` with at most `n` calls in flight; results keep the input order. */
export async function pool<T, R>(xs: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(xs.length);
  let next = 0;
  const worker = async () => {
    while (next < xs.length) {
      const i = next++;
      out[i] = await fn(xs[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, xs.length) }, worker));
  return out;
}
