import { unsignEmailLink } from "@/core/auth";
import { redirectClick } from "@/server/click";
import { env } from "@/server/env";

// Only the owner gets the email, so its signed links count as the owner's reads.
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  const { token } = await params;
  return redirectClick(req, unsignEmailLink(token, env.linkSecret), true);
}
