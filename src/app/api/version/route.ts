import { version } from "../../../../package.json";

// Public, unlike the rest of /api: hawk deploy checks it after a restart.
export function GET(): Response {
  return Response.json({ version });
}
