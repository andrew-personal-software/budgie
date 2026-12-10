import { cookies, headers } from "next/headers";
import { isOwner, SESSION_COOKIE } from "@/core/auth";
import { env } from "./env";

export async function currentOwner(): Promise<boolean> {
  const [c, h] = await Promise.all([cookies(), headers()]);
  return isOwner(c.get(SESSION_COOKIE)?.value, h.get("authorization"), { SESSION_SECRET: env.sessionSecret, API_TOKEN: env.apiToken });
}

export function ownerOf(req: Request): boolean {
  const cookie = /(?:^|;\s*)nl_session=([^;]+)/.exec(req.headers.get("cookie") ?? "")?.[1];
  return isOwner(cookie && decodeURIComponent(cookie), req.headers.get("authorization"), { SESSION_SECRET: env.sessionSecret, API_TOKEN: env.apiToken });
}
