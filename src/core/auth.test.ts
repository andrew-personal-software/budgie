import { expect, test } from "vitest";
import { bearerFrom, safeNext, sessionFrom, sessionValue, signEmailLink, signLink, unsignEmailLink, unsignLink, viewerFromSession } from "./auth";

// Made by the Python code (newsletter.auth) with secret "s".
const PY_LINK = "42.CsPUsuQmx7MjedUhZxKZ8Ui__-w";
const PY_EMAIL_LINK = "42.seHn4T6YYEycak-2n94e5SNU5Jg";

test("links match the Python signer", () => {
  expect(signLink(42, "s")).toBe(PY_LINK);
  expect(signEmailLink(42, "s")).toBe(PY_EMAIL_LINK);
  expect(unsignLink(PY_LINK, "s")).toBe(42);
  expect(unsignEmailLink(PY_EMAIL_LINK, "s")).toBe(42);
  expect(unsignLink(PY_EMAIL_LINK, "s")).toBeNull();
  expect(unsignLink("43.CsPUsuQmx7MjedUhZxKZ8Ui__-w", "s")).toBeNull();
  expect(unsignLink(PY_LINK, "")).toBeNull();
});

test("session: the signed cookie names the viewer until it ends", () => {
  const now = new Date("2026-12-31T12:00:00Z");
  const v = sessionValue({ username: "andrew", owner: true }, "s", now);
  expect(viewerFromSession(v, "s", now)).toEqual({ username: "andrew", owner: true });
  expect(viewerFromSession(v, "other", now)).toBeNull();
  expect(viewerFromSession(v, "s", new Date("2028-01-01T00:00:00Z"))).toBeNull();
  const [payload, sig] = v.split(".");
  const forged = Buffer.from(JSON.stringify({ u: "andrew", o: true, exp: 9e9 })).toString("base64url");
  expect(viewerFromSession(`${forged}.${sig}`, "s", now)).toBeNull();
  expect(viewerFromSession(payload, "s", now)).toBeNull();
  expect(viewerFromSession(undefined, "s", now)).toBeNull();
  expect(viewerFromSession(v, "", now)).toBeNull();
  expect(viewerFromSession(sessionValue({ username: "a b", owner: false }, "s", now), "s", now)).toBeNull();
});

test("session and bearer from headers", () => {
  expect(sessionFrom(new Headers({ cookie: "a=1; budgie-session=x.y; b=2" }))).toBe("x.y");
  expect(sessionFrom(new Headers({ cookie: "not-budgie-session=x" }))).toBeUndefined();
  expect(bearerFrom(new Headers({ authorization: "Bearer abc" }))).toBe("abc");
  expect(bearerFrom(new Headers({ authorization: "Basic abc" }))).toBeUndefined();
});

test("after sign-in, only a path on this site", () => {
  expect(safeNext("/saved?x=1")).toBe("/saved?x=1");
  for (const bad of ["//evil.dev", "/\\evil.dev", "https://evil.dev", "", null]) expect(safeNext(bad)).toBe("/");
});
