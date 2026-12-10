import { expect, test } from "vitest";
import { checkSession, hashPassword, isOwner, LoginLimiter, makeSession, signEmailLink, signLink, unsignEmailLink, unsignLink, verifyPassword } from "./auth";

// Made by the Python code (newsletter.auth) with secret "s".
const PY_LINK = "42.CsPUsuQmx7MjedUhZxKZ8Ui__-w";
const PY_EMAIL_LINK = "42.seHn4T6YYEycak-2n94e5SNU5Jg";
const PY_HASH = "scrypt$d125982a739e70b21fe8bd971eab8fe3$dcefde56cd84dacaef3ee7296eef063070a35663997ddd5efd683bcca94e36c3";
const PY_SESSION = "owner.axrZiw.a22qK9qLKY5cqoBQipOIoLrGrKo";

test("Python password hashes verify", () => {
  expect(verifyPassword("hunter2", PY_HASH)).toBe(true);
  expect(verifyPassword("wrong", PY_HASH)).toBe(false);
  expect(verifyPassword("x", "garbage")).toBe(false);
  expect(verifyPassword("pw", hashPassword("pw"))).toBe(true);
});

test("links match the Python signer", () => {
  expect(signLink(42, "s")).toBe(PY_LINK);
  expect(signEmailLink(42, "s")).toBe(PY_EMAIL_LINK);
  expect(unsignLink(PY_LINK, "s")).toBe(42);
  expect(unsignEmailLink(PY_EMAIL_LINK, "s")).toBe(42);
  expect(unsignLink(PY_EMAIL_LINK, "s")).toBeNull();
  expect(unsignLink("43.CsPUsuQmx7MjedUhZxKZ8Ui__-w", "s")).toBeNull();
  expect(unsignLink(PY_LINK, "")).toBeNull();
});

test("sessions: Python cookies still work, and expire after 180 days", () => {
  const issued = new Date(1796921739 * 1000);
  expect(checkSession(PY_SESSION, "s", new Date(issued.getTime() + 86400e3))).toBe(true);
  expect(checkSession(PY_SESSION, "s", new Date(issued.getTime() + 181 * 86400e3))).toBe(false);
  expect(checkSession(PY_SESSION, "t")).toBe(false);
  expect(checkSession(makeSession("s"), "s")).toBe(true);
  expect(checkSession(undefined, "s")).toBe(false);
});

test("owner by cookie or bearer token", () => {
  const env = { SESSION_SECRET: "s", API_TOKEN: "tok" };
  expect(isOwner(makeSession("s"), null, env)).toBe(true);
  expect(isOwner(undefined, "Bearer tok", env)).toBe(true);
  expect(isOwner(undefined, "Bearer nope", env)).toBe(false);
  expect(isOwner(undefined, "Bearer tok", { SESSION_SECRET: "s", API_TOKEN: "" })).toBe(false);
});

test("login limiter allows 10 failures an hour", () => {
  const l = new LoginLimiter();
  const t0 = new Date("2026-12-01T00:00:00Z");
  for (let i = 0; i < 10; i++) l.recordFailure(t0);
  expect(l.allowed(t0)).toBe(false);
  expect(l.allowed(new Date(t0.getTime() + 3600e3))).toBe(true);
});
