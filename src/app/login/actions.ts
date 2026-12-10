"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { LoginLimiter, makeSession, SESSION_COOKIE, SESSION_MAX_AGE, verifyPassword } from "@/core/auth";
import { env } from "@/server/env";

const g = globalThis as { budgieLimiter?: LoginLimiter };
const limiter = (g.budgieLimiter ??= new LoginLimiter());
const OPTS = { httpOnly: true, secure: true, sameSite: "lax" as const, path: "/" };

export async function login(_prev: { error: string } | null, form: FormData): Promise<{ error: string }> {
  if (!limiter.allowed()) return { error: "Too many attempts. Try again later." };
  const password = String(form.get("password") ?? "");
  if (!env.passwordHash || !verifyPassword(password, env.passwordHash)) {
    limiter.recordFailure();
    return { error: "Wrong password." };
  }
  (await cookies()).set(SESSION_COOKIE, makeSession(env.sessionSecret), { ...OPTS, maxAge: SESSION_MAX_AGE });
  redirect("/");
}

export async function logout(): Promise<void> {
  (await cookies()).delete({ name: SESSION_COOKIE, ...OPTS });
  redirect("/");
}
