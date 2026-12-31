import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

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

const USERNAME = /^[a-z0-9._@-]{1,64}$/i;
export const isUsername = (s: string) => USERNAME.test(s);

export type Viewer = { username: string; owner: boolean };

export const SESSION_COOKIE = "budgie-session";
export const SESSION_DAYS = 365;

/** A new sign-in token (what `pnpm budgie user add` prints) and the hash the users table keeps. */
export const newToken = () => randomBytes(32).toString("base64url");
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

const sessionSig = (payload: string, secret: string) => b64(createHmac("sha256", secret).update("budgie-session." + payload).digest());

/** The signed session cookie's value: who, owner or not, and when it ends. */
export function sessionValue(v: Viewer, secret: string, now: Date): string {
  const exp = Math.floor(now.getTime() / 1000) + SESSION_DAYS * 86400;
  const payload = b64(Buffer.from(JSON.stringify({ u: v.username, o: v.owner, exp })));
  return `${payload}.${sessionSig(payload, secret)}`;
}

/** The viewer a session cookie names, or null when it is forged, malformed or expired. */
export function viewerFromSession(value: string | undefined, secret: string, now: Date): Viewer | null {
  const i = value?.lastIndexOf(".") ?? -1;
  if (!value || !secret || i < 0) return null;
  const payload = value.slice(0, i);
  if (!same(value.slice(i + 1), sessionSig(payload, secret))) return null;
  try {
    const { u, o, exp } = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (typeof u !== "string" || !isUsername(u) || typeof o !== "boolean" || typeof exp !== "number") return null;
    return exp * 1000 > now.getTime() ? { username: u, owner: o } : null;
  } catch {
    return null;
  }
}

/** The session cookie's value from a Cookie header. */
export function sessionFrom(h: Headers): string | undefined {
  return /(?:^|;\s*)budgie-session=([^;]+)/.exec(h.get("cookie") ?? "")?.[1];
}

/** The token from `Authorization: Bearer <token>`. */
export const bearerFrom = (h: Headers) => /^Bearer\s+(\S+)$/i.exec(h.get("authorization") ?? "")?.[1];

/** Where to go after sign-in: a path on this site ("/x", not "//host" or a full URL), else "/". */
export const safeNext = (next: unknown) => (typeof next === "string" && /^\/(?![/\\])/.test(next) ? next : "/");
