"use client";

import { useState } from "react";
import { withBase } from "@/demo/flag";

type Value = "up" | "down" | null;

export function Thumbs({ itemId, initial, disabled, className = "" }: { itemId: number; initial: Value; disabled: boolean; className?: string }) {
  const [value, setValue] = useState<Value>(initial);
  const [busy, setBusy] = useState(false);

  async function press(v: "up" | "down") {
    setBusy(true);
    try {
      const resp = await fetch(withBase("/api/feedback"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ item_id: itemId, value: value === v ? "clear" : v }),
      });
      if (resp.ok) setValue((await resp.json()).value ?? null);
    } finally {
      setBusy(false);
    }
  }

  const base =
    "size-[2.6rem] rounded-full border border-rule bg-transparent text-[1.1rem] opacity-70 grayscale disabled:cursor-default disabled:opacity-35 aria-pressed:opacity-100 aria-pressed:grayscale-0";
  return (
    <div className={`flex gap-[.3rem] ${className}`} aria-busy={busy}>
      <button type="button" className={`${base} aria-pressed:border-pine aria-pressed:bg-pine-soft`} aria-label="More like this"
        aria-pressed={value === "up"} disabled={disabled || busy} onClick={() => press("up")}>
        👍
      </button>
      <button type="button" className={`${base} aria-pressed:border-brick aria-pressed:bg-brick-soft`} aria-label="Less like this"
        aria-pressed={value === "down"} disabled={disabled || busy} onClick={() => press("down")}>
        👎
      </button>
    </div>
  );
}
