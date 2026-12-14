import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "nl_session";
export const SESSION_MAX_AGE = 180 * 24 * 3600;
const SCRYPT = { N: 2 ** 14, r: 8, p: 1 };
const SESSION_VALUE = "owner";

const b64 = (b: Buffer) => b.toString("base64url");
const same = (a: string | Buffer, b: string | Buffer) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export function hashPassword(pw: string): string {
  const salt = randomBytes(16);
  return ["scrypt", salt.toString("hex"), scryptSync(pw, salt, 32, SCRYPT).toString("hex")].join("$");
}

export function verifyPassword(pw: string, stored: string): boolean {
  const [scheme, salt, hash, ...rest] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash || rest.length) return false;
  try {
    return same(scryptSync(pw, Buffer.from(salt, "hex"), 32, SCRYPT), Buffer.from(hash, "hex"));
  } catch {
    return false;
  }
}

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

// itsdangerous TimestampSigner, so session cookies from the Python app stay valid.
export function makeSession(secret: string, now = new Date()): string {
  const ts = Math.floor(now.getTime() / 1000);
  const bytes = Buffer.from(ts.toString(16).padStart(8, "0"), "hex");
  return sign(`${SESSION_VALUE}.${b64(bytes)}`, secret, "nl-session");
}

export function checkSession(token: string | undefined | null, secret: string, now = new Date()): boolean {
  if (!token || !secret) return false;
  const v = unsign(token, secret, "nl-session");
  if (v === null) return false;
  const [value, ts] = v.split(".");
  const issued = parseInt(Buffer.from(ts ?? "", "base64url").toString("hex") || "0", 16);
  const age = now.getTime() / 1000 - issued;
  return value === SESSION_VALUE && age >= -60 && age <= SESSION_MAX_AGE;
}

export function isOwner(
  cookie: string | undefined | null,
  authorization: string | null,
  env: { SESSION_SECRET?: string; API_TOKEN?: string },
): boolean {
  if (checkSession(cookie, env.SESSION_SECRET ?? "")) return true;
  if (!authorization || !env.API_TOKEN) return false;
  const [scheme, token] = authorization.trim().split(/\s+/, 2);
  return scheme.toLowerCase() === "bearer" && same(token ?? "", env.API_TOKEN);
}

/** Guards the password form: at most 10 failures an hour, across all clients. */
export class LoginLimiter {
  private failures: number[] = [];
  constructor(
    private max = 10,
    private windowMs = 3600e3,
  ) {}
  private prune(now: Date) {
    this.failures = this.failures.filter((t) => now.getTime() - t < this.windowMs);
  }
  allowed(now = new Date()): boolean {
    this.prune(now);
    return this.failures.length < this.max;
  }
  recordFailure(now = new Date()): void {
    this.prune(now);
    this.failures.push(now.getTime());
  }
}
