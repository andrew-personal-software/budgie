import { headers } from "next/headers";
import { sessionFrom, type Viewer, viewerFromSession } from "@/core/auth";

/**
 * The signed-in user, from the session cookie, or null. src/proxy.ts already turned away everyone else on gated paths, and
 * turned a bearer token into a session cookie. Dev without SESSION_SECRET is the owner.
 */
export function viewerOf(h: Headers): Viewer | null {
  const secret = process.env.SESSION_SECRET;
  if (!secret) return process.env.NODE_ENV === "production" ? null : { username: "dev", owner: true };
  return viewerFromSession(sessionFrom(h), secret, new Date());
}

export const currentViewer = async () => viewerOf(await headers());

export const currentOwner = async () => (await currentViewer())?.owner ?? false;

export const ownerOf = (req: Request) => viewerOf(req.headers)?.owner ?? false;
