import { headers } from "next/headers";
import { AuthError, type Viewer, viewerFrom } from "@/core/auth";
import { DEMO_USER } from "@/demo/data";
import { DEMO } from "@/demo/flag";

/** The signed-in Authentik user, or null. src/proxy.ts already turned away everyone else on gated paths. */
export function viewerOf(h: Headers): Viewer | null {
  if (DEMO) return { username: DEMO_USER, owner: true };
  try {
    return viewerFrom(h, process.env.BUDGIE_PROXY_SECRET, process.env.NODE_ENV === "production");
  } catch (err) {
    if (err instanceof AuthError) return null;
    throw err;
  }
}

export const currentViewer = async () => viewerOf(await headers());

export const currentOwner = async () => (await currentViewer())?.owner ?? false;

export const ownerOf = (req: Request) => viewerOf(req.headers)?.owner ?? false;
