import { checkSession, unsignLink } from "@/core/auth";
import { redirectClick } from "@/server/click";
import { env } from "@/server/env";

export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  const { token } = await params;
  // Clicks count only with the owner's session cookie (not a bearer token).
  const cookie = /(?:^|;\s*)nl_session=([^;]+)/.exec(req.headers.get("cookie") ?? "")?.[1];
  const owner = checkSession(cookie && decodeURIComponent(cookie), env.sessionSecret);
  return redirectClick(req, unsignLink(token, env.linkSecret), owner);
}
