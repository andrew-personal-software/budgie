import { checkSession, unsignReaderLink } from "@/core/auth";
import { redirectClick } from "@/server/click";
import { env } from "@/server/env";

// "Read on budgie" from the page: like /c, but opens the reader.
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  const { token } = await params;
  const cookie = /(?:^|;\s*)nl_session=([^;]+)/.exec(req.headers.get("cookie") ?? "")?.[1];
  const owner = checkSession(cookie && decodeURIComponent(cookie), env.sessionSecret);
  return redirectClick(req, unsignReaderLink(token, env.linkSecret), owner, "reader");
}
