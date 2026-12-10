"use client";

import { useActionState } from "react";
import { button, input } from "@/components/ui";
import { login } from "./actions";

export function LoginForm() {
  const [state, action, pending] = useActionState(login, null);
  return (
    <form action={action} className="grid max-w-[22rem] gap-[.6rem]">
      <label htmlFor="password">Password</label>
      <input id="password" name="password" type="password" autoComplete="current-password" required autoFocus className={input} />
      {state?.error && <p className="m-0 text-brick" role="alert">{state.error}</p>}
      <button className={button} disabled={pending}>Log in</button>
    </form>
  );
}
