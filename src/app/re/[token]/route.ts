import { unsignReaderEmailLink } from "@/core/auth";
import { redirectClick } from "@/server/click";
import { env } from "@/server/env";

// "Read on budgie" from the email: like /e (the owner's read), but opens the reader.
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  const { token } = await params;
  return redirectClick(req, unsignReaderEmailLink(token, env.linkSecret), true, "reader");
}
