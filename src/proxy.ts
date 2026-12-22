import { NextResponse, type NextRequest } from "next/server";
import { AuthError, viewerFrom } from "@/core/auth";
import { DEMO, VISITOR_COOKIE } from "@/demo/flag";

// No sign-in: uptime checks, and the email's signed links (only the owner gets the email). hawk's Caddy site
// skips Authentik for the same paths (AUTH_OPEN in hawk's apps/budgie.env).
const OPEN = [/^\/api\/version$/, /^\/healthz$/, /^\/e\/[^/]+$/, /^\/re\/[^/]+$/];
// In the demo, adding and refetching sources would fetch real sites into the sample data.
const DEMO_OFF = [/^\/api\/sources$/, /^\/api\/sources\/preview$/, /^\/api\/sources\/(\d+\/)?ingest$/];

/** Turns away requests without an Authentik user in a budgie group. Caddy already sent them to sign in. */
export function proxy(req: NextRequest): Response {
  const { pathname } = req.nextUrl;
  // The demo has no sign-in: everyone is its owner (`viewerOf`). Each visitor gets an id for their changes (src/demo/visitor.ts).
  if (DEMO) {
    if (req.method === "POST" && DEMO_OFF.some((p) => p.test(pathname))) {
      const message = "The demo can't add or refetch sources.";
      return Response.json({ detail: message, message }, { status: 403 });
    }
    if (req.cookies.has(VISITOR_COOKIE)) return NextResponse.next();
    const id = crypto.randomUUID();
    req.cookies.set(VISITOR_COOKIE, id);
    const res = NextResponse.next({ request: { headers: req.headers } });
    res.cookies.set(VISITOR_COOKIE, id, { path: req.nextUrl.basePath || "/", httpOnly: true, sameSite: "lax" });
    return res;
  }
  if (OPEN.some((p) => p.test(pathname))) return NextResponse.next();
  let status = 401;
  let message = "not signed in";
  try {
    if (viewerFrom(req.headers, process.env.BUDGIE_PROXY_SECRET, process.env.NODE_ENV === "production")) return NextResponse.next();
  } catch (err) {
    if (!(err instanceof AuthError)) throw err;
    ({ status, message } = err);
  }
  return pathname.startsWith("/api/") ? Response.json({ detail: message }, { status }) : new Response(message, { status });
}

// Everything but Next's static files. "/" on its own: under the demo's basePath the pattern misses the bare root.
export const config = { matcher: ["/", "/((?!_next/static|_next/image|favicon.ico).*)"] };
