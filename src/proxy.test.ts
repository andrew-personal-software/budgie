import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { sessionFrom, sessionValue, viewerFromSession } from "@/core/auth";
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

test("proxy: sign-in, email links and health checks are open; pages go to /login; the API answers 401", async () => {
  vi.stubEnv("SESSION_SECRET", "s");
  for (const path of ["/login", "/api/version", "/healthz", "/e/1.abc", "/re/1.abc"]) expect(passes(await call(path))).toBe(true);
  const home = await call("/");
  expect(home.status).toBe(307);
  expect(home.headers.get("location")).toBe("http://x/login");
  expect((await call("/saved?x=1")).headers.get("location")).toBe("http://x/login?next=%2Fsaved%3Fx%3D1");
  const api = await call("/api/sources");
  expect(api.status).toBe(401);
  expect(await api.json()).toEqual({ detail: "not signed in" });
  const cookie = `budgie-session=${sessionValue({ username: "ann", owner: false }, "s", new Date())}`;
  expect(passes(await call("/", { cookie }))).toBe(true);
  expect((await call("/", { cookie: `budgie-session=${sessionValue({ username: "ann", owner: true }, "other", new Date())}` })).status).toBe(307);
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
