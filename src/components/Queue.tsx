"use client";

import { useEffect, useState } from "react";
import type { Listed } from "@/core/lists";
import { LIST_EVENT, type ListChange } from "./useLists";
import { ListedPosts } from "./ListedPosts";
import { heading } from "./ui";
import { withBase } from "@/demo/flag";

/** The viewer's Queue above today's posts. It reloads when a post joins or leaves it, and hides when empty. */
export function Queue({ initial }: { initial: Listed[] }) {
  const [items, setItems] = useState(initial);

  useEffect(() => {
    const on = async (e: Event) => {
      if ((e as CustomEvent<ListChange>).detail.list !== "queue") return;
      const resp = await fetch(withBase("/api/lists/queue"));
      if (resp.ok) setItems((await resp.json()).items);
    };
    window.addEventListener(LIST_EVENT, on);
    return () => window.removeEventListener(LIST_EVENT, on);
  }, []);

  if (!items.length) return null;
  return (
    <section aria-labelledby="queue" className="mb-10">
      <h2 id="queue" className={heading}>Queue</h2>
      <ListedPosts items={items} />
    </section>
  );
}
