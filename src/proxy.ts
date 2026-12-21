import { NextResponse, type NextRequest } from "next/server";
import { AuthError, viewerFrom } from "@/core/auth";
import { DEMO } from "@/demo/data";

// No sign-in: uptime checks, and the email's signed links (only the owner gets the email). hawk's Caddy site
// skips Authentik for the same paths (AUTH_OPEN in hawk's apps/budgie.env).
const OPEN = [/^\/api\/version$/, /^\/healthz$/, /^\/e\/[^/]+$/, /^\/re\/[^/]+$/];

/** Turns away requests without an Authentik user in a budgie group. Caddy already sent them to sign in. */
export function proxy(req: NextRequest): Response {
  const { pathname } = req.nextUrl;
  // The demo has only the landing page (from sample data) and no sign-in.
  if (DEMO) return pathname === "/" ? NextResponse.next() : NextResponse.redirect(new URL(`${req.nextUrl.basePath}/`, req.url));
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

// Everything but Next's static files.
export const config = { matcher: "/((?!_next/static|_next/image|favicon.ico).*)" };
