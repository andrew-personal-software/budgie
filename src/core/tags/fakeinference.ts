import { Inference } from "./client";

// Test helper: a fake inference service behind Inference, with a fake clock (sleep moves it on).
export class FakeInference {
  calls: { method: string; path: string; body: Record<string, unknown> | null; headers: Headers }[] = [];
  clock = 0;
  /** /health status codes in order; the last one repeats. */
  health: number[] = [200];
  wakeStatus = 202;
  chatStatus = 200;
  /** Stage 1 answer for a post, given the user message. */
  freeTags: (user: string) => string[] = () => ["databases", "rust lang"];
  /** Stage 2 answer for a free tag. */
  alias: (tag: string) => string = () => "none";

  paths(): string[] {
    return this.calls.map((c) => `${c.method} ${c.path}`);
  }

  private async respond(url: string, init: RequestInit = {}): Promise<Response> {
    const path = new URL(url).pathname;
    const method = init.method ?? "GET";
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    this.calls.push({ method, path, body, headers: new Headers(init.headers) });
    if (path === "/wake") return new Response("{}", { status: this.wakeStatus });
    if (path === "/health") {
      const status = this.health.length > 1 ? this.health.shift()! : this.health[0];
      return Response.json({ status: status === 200 ? "ready" : "loading" }, { status });
    }
    if (path === "/v1/chat/completions" && body) {
      if (this.chatStatus !== 200) return new Response("boom", { status: this.chatStatus });
      const messages = body.messages as { content: string }[];
      const user = messages[1].content;
      const content = user.startsWith("Tag: ") ? { tag: this.alias(user.slice(5)) } : { tags: this.freeTags(user) };
      return Response.json({ choices: [{ message: { content: JSON.stringify(content) } }] });
    }
    return new Response("not found", { status: 404 });
  }

  inference(o: { key?: string; secret?: string } = {}): Inference {
    return new Inference({
      url: "https://inference.test",
      ...o,
      fetch: ((input: string | URL | Request, init?: RequestInit) => this.respond(String(input), init)) as typeof fetch,
      sleep: async (ms) => {
        this.clock += ms;
      },
      now: () => this.clock,
    });
  }
}
