import { body, fail, guard, NO_FEED, urlBody } from "@/server/api";
import { runPython } from "@/server/python";

export async function POST(req: Request): Promise<Response> {
  const denied = guard(req);
  if (denied) return denied;
  const b = await body(req, urlBody);
  if (!b) return fail(422, "Invalid request body");
  const found = (await runPython(["preview", b.url])) as { found: boolean };
  return Response.json(found.found ? found : { found: false, message: NO_FEED });
}
