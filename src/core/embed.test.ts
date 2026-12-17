import { expect, test } from "vitest";
import { canEmbed, framable } from "./embed";

const h = (o: Record<string, string>) => new Headers(o);

test("no frame headers: framable", () => {
  expect(framable(h({}))).toBe(true);
  expect(framable(h({ "content-security-policy": "default-src 'self'; img-src *" }))).toBe(true);
});

test("any X-Frame-Options blocks another site", () => {
  expect(framable(h({ "x-frame-options": "DENY" }))).toBe(false);
  expect(framable(h({ "x-frame-options": "sameorigin" }))).toBe(false);
});

test("frame-ancestors blocks unless it allows any https site", () => {
  expect(framable(h({ "content-security-policy": "frame-ancestors 'none'" }))).toBe(false);
  expect(framable(h({ "content-security-policy": "default-src *; frame-ancestors 'self' https://x.com" }))).toBe(false);
  expect(framable(h({ "content-security-policy": "frame-ancestors *" }))).toBe(true);
  expect(framable(h({ "content-security-policy": "frame-ancestors https:" }))).toBe(true);
  // Two policies: both must allow it.
  expect(framable(h({ "content-security-policy": "frame-ancestors *, frame-ancestors 'none'" }))).toBe(false);
});

test("a report-only policy doesn't block", () => {
  expect(framable(h({ "content-security-policy-report-only": "frame-ancestors 'none'" }))).toBe(true);
});

const respond = (status: number, headers: Record<string, string> = {}) =>
  (async () => new Response("<html></html>", { status, headers })) as unknown as typeof fetch;

test("canEmbed: only https pages that answer 2xx and allow framing", async () => {
  expect(await canEmbed("https://a.example/1", { fetch: respond(200) })).toBe(true);
  expect(await canEmbed("https://a.example/2", { fetch: respond(200, { "x-frame-options": "DENY" }) })).toBe(false);
  expect(await canEmbed("https://a.example/3", { fetch: respond(403) })).toBe(false);
  expect(await canEmbed("http://a.example/4", { fetch: respond(200) })).toBe(false);
  const fail = (async () => { throw new Error("timeout"); }) as unknown as typeof fetch;
  expect(await canEmbed("https://a.example/5", { fetch: fail })).toBe(false);
});

test("canEmbed caches by URL", async () => {
  let calls = 0;
  const f = (async () => { calls++; return new Response("", { status: 200 }); }) as unknown as typeof fetch;
  await canEmbed("https://cache.example/1", { fetch: f });
  await canEmbed("https://cache.example/1", { fetch: f });
  expect(calls).toBe(1);
});
