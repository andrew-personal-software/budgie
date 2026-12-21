"use client";

import type { List } from "@/core/lists";
import { DEMO, demoDay, demoLanding, listed } from "@/demo/data";

/**
 * In the demo, answers the card buttons' API calls (Save, Queue, past days) from memory, so they work with no server. A
 * reload starts over. Runs when this module loads, before anything can be clicked.
 */
if (DEMO && typeof window !== "undefined") {
  const lists = demoLanding().lists;
  const real = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const path = new URL(input instanceof Request ? input.url : String(input), location.href).pathname;
    if (path === "/api/lists" && init?.method === "POST") {
      const { item_id, list, on } = JSON.parse(String(init.body)) as { item_id: number; list: List; on: boolean };
      const now = (lists.get(item_id) ?? []).filter((l) => l !== list);
      lists.set(item_id, on ? [...now, list] : now);
      return Response.json({ lists: lists.get(item_id) });
    }
    if (path === "/api/lists/queue") return Response.json({ items: listed("queue", lists) });
    const day = path.match(/^\/api\/days\/([\d-]+)$/)?.[1];
    if (day) {
      const data = demoDay(day, lists);
      return data ? Response.json(data) : Response.json({ detail: "no such day" }, { status: 404 });
    }
    return real(input, init);
  };
}

/** The strip above the nav in the demo. */
export function DemoBar() {
  if (!DEMO) return null;
  return (
    <div className="bg-pine-soft px-4 py-1 text-center text-[.78rem] text-pine">
      Demo with sample posts. Save and Queue work; a reload starts over.
    </div>
  );
}
