import { NextResponse, type NextRequest } from "next/server";
import { bearerFrom, SESSION_COOKIE, sessionValue } from "@/core/auth";
import { userByToken } from "@/core/users";
import { db } from "@/server/db";

/**
 * Anyone can read the pages; each /api write checks who sent it (src/server/api.ts). A bearer token (the phone's share
 * sheet) becomes a session cookie on the request, so the routes read one kind of sign-in. A wrong token is a 401.
 */
export async function proxy(req: NextRequest): Promise<Response> {
  const bearer = bearerFrom(req.headers);
  if (!bearer) return NextResponse.next();
  const user = await userByToken(db(), bearer);
  const secret = process.env.SESSION_SECRET;
  if (!user || !secret) return Response.json({ detail: "bad token" }, { status: 401 });
  const headers = new Headers(req.headers);
  headers.set("cookie", `${SESSION_COOKIE}=${sessionValue(user, secret, new Date())}`);
  return NextResponse.next({ request: { headers } });
}

// Everything but Next's static files.
export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
