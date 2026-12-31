import { version } from "../../../../package.json";

// Public, unlike the rest of /api: uptime checks read it.
export function GET(): Response {
  return Response.json({ version });
}
