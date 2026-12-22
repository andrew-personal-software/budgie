"use client";

import { useEffect, useState } from "react";
import type { List } from "@/core/lists";
import { withBase } from "@/demo/flag";

/** Sent on window after a list change, so every card for the item and the Queue section catch up. */
export const LIST_EVENT = "budgie:lists";
export type ListChange = { itemId: number; list: List; lists: List[] };

/** The item's lists for the signed-in user, kept in step with every other control for it. `initial` undefined: nobody signed in. */
export function useLists(itemId: number | undefined, initial: List[] | undefined) {
  const [lists, setLists] = useState(initial);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const on = (e: Event) => {
      const c = (e as CustomEvent<ListChange>).detail;
      if (c.itemId === itemId) setLists(c.lists);
    };
    window.addEventListener(LIST_EVENT, on);
    return () => window.removeEventListener(LIST_EVENT, on);
  }, [itemId]);

  async function toggle(list: List) {
    if (itemId === undefined || !lists) return;
    setBusy(true);
    try {
      const resp = await fetch(withBase("/api/lists"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ item_id: itemId, list, on: !lists.includes(list) }),
      });
      if (!resp.ok) return;
      const detail: ListChange = { itemId, list, lists: (await resp.json()).lists };
      window.dispatchEvent(new CustomEvent(LIST_EVENT, { detail }));
    } finally {
      setBusy(false);
    }
  }

  return { lists, busy, toggle };
}
