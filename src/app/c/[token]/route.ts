import { unsignLink } from "@/core/auth";
import { redirectClick } from "@/server/click";
import { env } from "@/server/env";
import { ownerOf } from "@/server/owner";

export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  const { token } = await params;
  // Clicks count as reads only for the owner (Authentik group budgie-admin).
  const owner = ownerOf(req);
  return redirectClick(req, unsignLink(token, env.linkSecret), owner);
}
