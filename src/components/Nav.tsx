"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { logout } from "@/app/login/actions";

const LINKS = [
  ["/", "Today"],
  ["/history", "History"],
  ["/archive", "Archive"],
  ["/sources", "Sources"],
] as const;

export function Nav({ owner }: { owner: boolean }) {
  const path = usePathname();
  const link = "text-muted no-underline hover:text-ink aria-[current=page]:text-ink";
  return (
    <nav className="mb-8 flex items-baseline gap-[1.1rem] text-[.9rem] lg:mb-12">
      {LINKS.map(([href, label]) => (
        <Link key={href} href={href} className={link} aria-current={path === href ? "page" : undefined}>
          {label}
        </Link>
      ))}
      {owner ? (
        <form action={logout} className="ml-auto">
          <button className="text-muted hover:text-ink">Log out</button>
        </form>
      ) : (
        <Link href="/login" className={`${link} ml-auto`} aria-current={path === "/login" ? "page" : undefined}>
          Log in
        </Link>
      )}
    </nav>
  );
}
