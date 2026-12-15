import { ownerOf, viewerOf } from "./owner";

export const NO_FEED = "No feed found";
export const fail = (status: number, detail: string) => Response.json({ detail }, { status });

const notJson = (req: Request) => {
  const type = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  return type !== "application/json" ? fail(415, "Content-Type must be application/json") : null;
};

/** Guard for every /api write: owner (401) and a JSON body (415, the CSRF guard). */
export function guard(req: Request): Response | null {
  if (!ownerOf(req)) return fail(401, "Owner only");
  return notJson(req);
}

/** Like `guard`, for writes any signed-in user makes about themself. Returns their username or the refusal. */
export function viewerGuard(req: Request): { username: string } | Response {
  const viewer = viewerOf(req.headers);
  if (!viewer) return fail(401, "Sign in first");
  return notJson(req) ?? { username: viewer.username };
}

/** The parsed body, or null when it is not JSON or `check` rejects it. */
export async function body<T>(req: Request, check: (v: Record<string, unknown>) => T | null): Promise<T | null> {
  try {
    const v = await req.json();
    return v && typeof v === "object" ? check(v) : null;
  } catch {
    return null;
  }
}

export const urlBody = (v: Record<string, unknown>) => (typeof v.url === "string" ? { url: v.url } : null);

/** Postgres integer ids are int32; a larger number names nothing. */
export const isId = (n: number) => Number.isInteger(n) && n >= 1 && n <= 2147483647;
