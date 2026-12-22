"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { DEMO, withBase } from "@/demo/flag";

/** The strip above the nav in the demo. After each page it saves what the page changed (src/app/api/demo). */
export function DemoBar() {
  const path = usePathname();
  useEffect(() => {
    if (DEMO) void fetch(withBase("/api/demo"), { method: "POST" }).catch(() => {});
  }, [path]);
  if (!DEMO) return null;
  return (
    <div className="bg-pine-soft px-4 py-1 text-center text-[.78rem] text-pine">
      Demo with sample data. Your changes stay in this browser until you close it. Adding sources is off.
    </div>
  );
}
