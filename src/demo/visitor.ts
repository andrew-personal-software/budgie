import { cookies } from "next/headers";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { BASE_PATH, VISITOR_COOKIE } from "./flag";
import type { Store, Tables } from "./overlay";

// The visitor's tables, deflated, in chunks under the browser's 4 KB cookie limit. Session cookies: gone when the browser closes.
const STATE = "budgie_demo";
const CHUNK = 3800;
const MAX_CHUNKS = 8;

/** `day` is the sample data's issue date: tables from an older day are dropped. `n` counts writes, so the newest copy wins. */
type State = { day: string; n: number; tables: Tables };
type Jar = Awaited<ReturnType<typeof cookies>>;

// What a page render wrote: it can't set cookies, so the copy waits here until `syncVisitor` (a route handler) can.
// On globalThis: route handlers and pages are bundled apart, each with its own copy of this module.
const g = globalThis as { budgieDemoPending?: Map<string, { state: State; at: number }> };
const pending = (g.budgieDemoPending ??= new Map());
const PENDING_MS = 60 * 60 * 1000;

function fromCookie(jar: Jar): State | null {
  const parts = Array.from({ length: MAX_CHUNKS }, (_, i) => jar.get(`${STATE}.${i}`)?.value ?? "");
  const end = parts.indexOf("");
  if (end <= 0) return null;
  try {
    return JSON.parse(inflateRawSync(Buffer.from(parts.slice(0, end).join(""), "base64url")).toString()) as State;
  } catch {
    return null;
  }
}

/** Throws in a page render, where Next doesn't allow setting cookies. */
function toCookie(jar: Jar, state: State): void {
  const data = deflateRawSync(JSON.stringify(state)).toString("base64url");
  const chunks = data.match(new RegExp(`.{1,${CHUNK}}`, "g")) ?? [];
  if (chunks.length > MAX_CHUNKS) return; // Too much to keep: the visitor's later changes last only on this server.
  const opts = { path: BASE_PATH || "/", httpOnly: true, sameSite: "lax" } as const;
  chunks.forEach((c, i) => jar.set(`${STATE}.${i}`, c, opts));
  for (let i = chunks.length; i < MAX_CHUNKS && jar.get(`${STATE}.${i}`); i++) jar.delete({ name: `${STATE}.${i}`, path: opts.path });
}

const newest = (a: State | null, b: State | null) => (!a ? b : !b ? a : a.n >= b.n ? a : b);

/** The current visitor's tables, kept in their browser's cookies. Null outside a request or before the proxy gave them an id. */
export async function visitorStore(day: string): Promise<Store | null> {
  let jar: Jar;
  try {
    jar = await cookies();
  } catch {
    return null;
  }
  const id = jar.get(VISITOR_COOKIE)?.value;
  if (!id) return null;
  const current = () => {
    const s = newest(pending.get(id)?.state ?? null, fromCookie(jar));
    return s?.day === day ? s : null;
  };
  return {
    get: async () => current()?.tables ?? null,
    put: async (tables) => {
      const was = current();
      if (JSON.stringify(tables) === JSON.stringify(was?.tables)) return; // A page view: nothing kept changed.
      const state = { day, n: (was?.n ?? 0) + 1, tables };
      const now = Date.now();
      for (const [k, v] of pending) if (now - v.at > PENDING_MS) pending.delete(k);
      pending.set(id, { state, at: now });
      try {
        toCookie(jar, state);
      } catch {
        // A page render (the reader marking a post read): `syncVisitor` writes the cookie on the next request.
      }
    },
  };
}

/** Writes a page render's pending tables into the visitor's cookies. For a route handler. */
export async function syncVisitor(): Promise<void> {
  const jar = await cookies();
  const id = jar.get(VISITOR_COOKIE)?.value;
  const p = id ? pending.get(id)?.state : null;
  if (p && p.n > (fromCookie(jar)?.n ?? 0)) toCookie(jar, p);
}
