import { NextRequest } from "next/server";
import { afterEach, expect, test, vi } from "vitest";
import { proxy } from "./proxy";

afterEach(() => vi.unstubAllEnvs());
const call = (path: string, headers: Record<string, string> = {}) => proxy(new NextRequest(`http://x${path}`, { headers }));

test("proxy: email links and health checks are open; the rest needs a budgie user", async () => {
  vi.stubEnv("BUDGIE_PROXY_SECRET", "p");
  for (const path of ["/api/version", "/healthz", "/e/1.abc", "/re/1.abc"]) expect(call(path).headers.get("x-middleware-next")).toBe("1");
  expect(call("/").status).toBe(401);
  expect(call("/c/1.abc").status).toBe(401);
  const api = call("/api/sources");
  expect(api.status).toBe(401);
  expect(await api.json()).toEqual({ detail: "not signed in" });
  const signedIn = { "x-budgie-proxy-secret": "p", "x-authentik-username": "andrew" };
  expect(call("/", { ...signedIn, "x-authentik-groups": "other" }).status).toBe(403);
  expect(call("/", { ...signedIn, "x-authentik-groups": "budgie-user" }).headers.get("x-middleware-next")).toBe("1");
});
