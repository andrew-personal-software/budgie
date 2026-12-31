"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { safeNext, SESSION_COOKIE, SESSION_DAYS, sessionValue } from "@/core/auth";
import { userByToken } from "@/core/users";
import { db } from "@/server/db";
import { env } from "@/server/env";

/** Signs in with a token from `pnpm budgie user add`, then opens `next`. */
export async function login(form: FormData): Promise<void> {
  const next = safeNext(form.get("next"));
  const token = String(form.get("token") ?? "").trim();
  const user = await userByToken(db(), token);
  if (!user) redirect(`/login?wrong=1&next=${encodeURIComponent(next)}`);
  (await cookies()).set(SESSION_COOKIE, sessionValue(user, env.sessionSecret, new Date()), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: SESSION_DAYS * 86400,
  });
  redirect(next);
}

/** Forgets the session cookie on this browser, then opens the landing page. */
export async function logout(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/");
}
