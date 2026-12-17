"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { NavSearch, NavSearchFallback } from "./NavSearch";

const link = "text-muted no-underline hover:text-ink aria-[current=page]:text-ink";
const inSources = (path: string) => /^\/sources?(\/|$)/.test(path);

/** Budgie, Activity, Saved and Sources, then search on the right: the bar on desktop, an icon that opens it over the row on phones. Sources is lit on the source pages too. */
export function Nav() {
  const path = usePathname();
  return (
    <nav className="relative mb-8 flex flex-wrap items-center gap-x-3 gap-y-2 text-[.82rem] sm:gap-x-[1.3rem] sm:text-[.9rem] lg:mb-12">
      <Link href="/" className={`${link} font-semibold`} aria-current={path === "/" ? "page" : undefined}>Budgie</Link>
      <Link href="/activity" className={link} aria-current={path === "/activity" ? "page" : undefined}>Activity</Link>
      <Link href="/saved" className={link} aria-current={path === "/saved" ? "page" : undefined}>Saved</Link>
      <Link href="/sources" className={link} aria-current={inSources(path) ? "page" : undefined}>Sources</Link>
      <Suspense fallback={<NavSearchFallback />}><NavSearch /></Suspense>
    </nav>
  );
}
