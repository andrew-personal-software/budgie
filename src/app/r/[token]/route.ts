import { unsignReaderLink } from "@/core/auth";
import { redirectClick } from "@/server/click";
import { env } from "@/server/env";
import { ownerOf } from "@/server/owner";

// "Read on budgie" from the page: like /c, but opens the reader.
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  const { token } = await params;
  const owner = ownerOf(req);
  return redirectClick(req, unsignReaderLink(token, env.linkSecret), owner, "reader");
}
