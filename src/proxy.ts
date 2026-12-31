import { NextResponse, type NextRequest } from "next/server";
import { bearerFrom, SESSION_COOKIE, sessionValue } from "@/core/auth";
import { userByToken } from "@/core/users";
import { db } from "@/server/db";
import { viewerOf } from "@/server/owner";

// No sign-in: the sign-in page, uptime checks, and the email's signed links (only the owner gets the email).
const OPEN = [/^\/login$/, /^\/api\/version$/, /^\/healthz$/, /^\/e\/[^/]+$/, /^\/re\/[^/]+$/];

const refuse = (req: NextRequest, detail: string) => {
  const { pathname, search } = req.nextUrl;
  if (pathname.startsWith("/api/")) return Response.json({ detail }, { status: 401 });
  const login = new URL("/login", req.url);
  if (pathname !== "/") login.searchParams.set("next", pathname + search);
  return NextResponse.redirect(login);
};

/**
 * Turns away requests without a signed-in user: pages go to /login, the API answers 401. A bearer token (the phone's share
 * sheet) becomes a session cookie on the request, so the routes read one kind of sign-in.
 */
export async function proxy(req: NextRequest): Promise<Response> {
  if (OPEN.some((p) => p.test(req.nextUrl.pathname))) return NextResponse.next();
  const bearer = bearerFrom(req.headers);
  if (bearer) {
    const user = await userByToken(db(), bearer);
    const secret = process.env.SESSION_SECRET;
    if (!user || !secret) return refuse(req, "bad token");
    const headers = new Headers(req.headers);
    headers.set("cookie", `${SESSION_COOKIE}=${sessionValue(user, secret, new Date())}`);
    return NextResponse.next({ request: { headers } });
  }
  return viewerOf(req.headers) ? NextResponse.next() : refuse(req, "not signed in");
}

// Everything but Next's static files.
export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
