"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { quietButton } from "./ui";
import { withBase } from "@/demo/flag";

export function Unsubscribe({ id }: { id: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    const resp = await fetch(withBase(`/api/sources/${id}`), { method: "DELETE", headers: { "Content-Type": "application/json" }, body: "{}" });
    setBusy(false);
    if (resp.ok) router.refresh();
  }
  return (
    <button type="button" className={`${quietButton} col-end-[-1] row-span-2 row-start-1 self-center`} disabled={busy} onClick={go}>
      Unsubscribe
    </button>
  );
}
