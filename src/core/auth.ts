import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const b64 = (b: Buffer) => b.toString("base64url");
const same = (a: string | Buffer, b: string | Buffer) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

// itsdangerous Signer (HMAC-SHA1, django-concat key derivation), so links signed by the Python app still work.
function signature(value: string, secret: string, salt: string): string {
  const key = createHash("sha1").update(salt + "signer" + secret).digest();
  return b64(createHmac("sha1", key).update(value).digest());
}

function sign(value: string, secret: string, salt: string): string {
  return `${value}.${signature(value, secret, salt)}`;
}

function unsign(token: string, secret: string, salt: string): string | null {
  const i = token.lastIndexOf(".");
  if (!secret || i < 0) return null;
  const value = token.slice(0, i);
  return same(token.slice(i + 1), signature(value, secret, salt)) ? value : null;
}

export function signLink(id: number, secret: string, salt = "nl-click"): string {
  return sign(String(id), secret, salt);
}

export function unsignLink(token: string, secret: string, salt = "nl-click"): number | null {
  const v = unsign(token, secret, salt);
  return v !== null && /^\d+$/.test(v) ? Number(v) : null;
}

// Email links carry their own salt: only the owner gets the email, so a click on one counts as the owner's read.
export const signEmailLink = (id: number, secret: string) => signLink(id, secret, "nl-email-click");
export const unsignEmailLink = (token: string, secret: string) => unsignLink(token, secret, "nl-email-click");

// Reader links: same ids, their own salts, so a /c token can't open /r and the other way round.
export const signReaderLink = (id: number, secret: string) => signLink(id, secret, "nl-reader");
export const unsignReaderLink = (token: string, secret: string) => unsignLink(token, secret, "nl-reader");
export const signReaderEmailLink = (id: number, secret: string) => signLink(id, secret, "nl-email-reader");
export const unsignReaderEmailLink = (token: string, secret: string) => unsignLink(token, secret, "nl-email-reader");

export const OWNER_GROUP = "budgie-admin";
export const READER_GROUP = "budgie-user";
const USERNAME = /^[a-z0-9._@-]+$/i;

export type Viewer = { username: string; owner: boolean };

export class AuthError extends Error {
  constructor(public status: 401 | 403, message: string) {
    super(message);
  }
}

/**
 * Who sent the request. Caddy's forward auth adds X-Budgie-Proxy-Secret and the X-Authentik-* headers, and
 * strips them from the client. Without the secret, nobody is signed in. Dev without BUDGIE_PROXY_SECRET is the owner.
 * Returns null when nobody is signed in; throws 403 for a signed-in user outside the budgie groups.
 */
export function viewerFrom(h: Headers, secret: string | undefined, production: boolean): Viewer | null {
  if (!secret) {
    if (production) throw new AuthError(401, "server misconfigured: set BUDGIE_PROXY_SECRET");
    return { username: "dev", owner: true };
  }
  if (!same(h.get("x-budgie-proxy-secret") ?? "", secret)) return null;
  const username = h.get("x-authentik-username");
  if (!username) return null;
  if (!USERNAME.test(username)) throw new AuthError(403, "invalid username");
  const groups = (h.get("x-authentik-groups") ?? "").split("|");
  if (!groups.includes(OWNER_GROUP) && !groups.includes(READER_GROUP)) throw new AuthError(403, "no access to budgie");
  return { username, owner: groups.includes(OWNER_GROUP) };
}
