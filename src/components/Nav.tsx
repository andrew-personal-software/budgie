"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const link = "text-muted no-underline hover:text-ink aria-[current=page]:text-ink";
const inSources = (path: string) => /^\/sources?(\/|$)/.test(path);

/** Budgie, Activity, Saved (not built yet) and Sources. Sources is lit on the source pages too. */
export function Nav() {
  const path = usePathname();
  return (
    <nav className="mb-8 flex flex-wrap items-baseline gap-x-3 gap-y-2 text-[.82rem] sm:gap-x-[1.3rem] sm:text-[.9rem] lg:mb-12">
      <Link href="/" className={`${link} font-semibold`} aria-current={path === "/" ? "page" : undefined}>Budgie</Link>
      <Link href="/activity" className={link} aria-current={path === "/activity" ? "page" : undefined}>Activity</Link>
      <span aria-disabled="true" title="Coming soon" className="cursor-default text-muted/60">
        Saved <span className="rounded-full bg-rule px-[.35rem] py-[.05rem] align-[.1em] text-[.62rem] text-muted">soon</span>
      </span>
      <Link href="/sources" className={link} aria-current={inSources(path) ? "page" : undefined}>Sources</Link>
    </nav>
  );
}
