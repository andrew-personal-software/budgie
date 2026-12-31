import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { sessionFrom, viewerFromSession } from "@/core/auth";
import { testDb } from "@/core/testdb";
import { addUser } from "@/core/users";
import { setDb } from "@/server/db";
import { proxy } from "./proxy";

let t: Awaited<ReturnType<typeof testDb>>;
beforeAll(async () => {
  t = await testDb();
  setDb(t.db);
});
afterAll(() => t.drop());
afterEach(() => vi.unstubAllEnvs());

const call = (path: string, headers: Record<string, string> = {}) => proxy(new NextRequest(`http://x${path}`, { headers }));
const passes = (r: Response) => r.headers.get("x-middleware-next") === "1";

test("proxy: anyone can open the pages and the API; the routes check writes", async () => {
  vi.stubEnv("SESSION_SECRET", "s");
  for (const path of ["/", "/saved", "/login", "/api/sources", "/e/1.abc"]) expect(passes(await call(path))).toBe(true);
});

test("proxy: a bearer token becomes the user's session on the request", async () => {
  vi.stubEnv("SESSION_SECRET", "s");
  const token = await addUser(t.db, "andrew", true);
  const ok = await call("/api/sources", { authorization: `Bearer ${token}` });
  expect(passes(ok)).toBe(true);
  const forwarded = new Headers({ cookie: ok.headers.get("x-middleware-request-cookie") ?? "" });
  expect(viewerFromSession(sessionFrom(forwarded), "s", new Date())).toEqual({ username: "andrew", owner: true });
  expect((await call("/api/sources", { authorization: "Bearer nope" })).status).toBe(401);
});
