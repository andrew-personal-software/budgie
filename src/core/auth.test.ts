import { expect, test } from "vitest";
import { AuthError, signEmailLink, signLink, unsignEmailLink, unsignLink, viewerFrom } from "./auth";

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

test("viewer: Authentik headers count only with Caddy's secret", () => {
  const h = (extra: Record<string, string>) => new Headers({ "x-budgie-proxy-secret": "p", "x-authentik-username": "andrew", ...extra });
  expect(viewerFrom(h({ "x-authentik-groups": "authentik Admins|budgie-admin" }), "p", true)).toEqual({ username: "andrew", owner: true });
  expect(viewerFrom(h({ "x-authentik-groups": "budgie-user" }), "p", true)).toEqual({ username: "andrew", owner: false });
  expect(() => viewerFrom(h({ "x-authentik-groups": "sparrow-user" }), "p", true)).toThrow(AuthError);
  expect(viewerFrom(h({ "x-budgie-proxy-secret": "nope", "x-authentik-groups": "budgie-admin" }), "p", true)).toBeNull();
  expect(viewerFrom(new Headers({ "x-budgie-proxy-secret": "p" }), "p", true)).toBeNull();
  expect(viewerFrom(new Headers({ authorization: "Bearer p" }), "p", true)).toBeNull();
});

test("viewer: without BUDGIE_PROXY_SECRET, dev is the owner and production refuses", () => {
  expect(viewerFrom(new Headers(), undefined, false)).toEqual({ username: "dev", owner: true });
  expect(() => viewerFrom(new Headers(), undefined, true)).toThrow("BUDGIE_PROXY_SECRET");
});
