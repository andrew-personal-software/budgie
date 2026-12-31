import { button, input, Page } from "@/components/ui";
import { login } from "./actions";

export const metadata = { title: "Sign in" };

/** Paste the token Andrew sent you. It keeps you signed in on this browser for a year. */
export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { wrong, next } = await searchParams;
  return (
    <Page title="Sign in">
      <form action={login} className="flex flex-col gap-3">
        <input type="hidden" name="next" value={typeof next === "string" ? next : "/"} />
        <input name="token" type="password" required autoFocus autoComplete="current-password" aria-label="Token"
          placeholder="Token" className={input} />
        {wrong && <p className="text-red-700">That token is not right.</p>}
        <button className={`${button} self-start`}>Sign in</button>
      </form>
    </Page>
  );
}
