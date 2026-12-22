"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { button, input } from "./ui";
import { withBase } from "@/demo/flag";

type Preview = { found: true; title: string; site_domain: string; preview_titles: string[] } | { found: false; message?: string };

async function post(url: string, body: unknown) {
  const resp = await fetch(withBase(url), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { ok: resp.ok, data: await resp.json().catch(() => ({})) };
}

export function AddSource() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ url: string; data: Preview & { found: true } } | null>(null);
  const [busy, setBusy] = useState(false);

  async function find(e: React.FormEvent) {
    e.preventDefault();
    setPreview(null);
    setStatus("Looking for a feed…");
    const target = url.trim();
    const { ok, data } = await post("/api/sources/preview", { url: target });
    if (!ok || !data.found) return setStatus(data.message || "No feed found");
    setStatus(null);
    setPreview({ url: target, data });
  }

  async function subscribe() {
    if (!preview) return;
    setBusy(true);
    const { data } = await post("/api/sources", { url: preview.url });
    setBusy(false);
    setPreview(null);
    setStatus(data.message || "Something went wrong. Try again.");
    if (data.id) {
      setUrl("");
      router.refresh();
    }
  }

  return (
    <>
      <form className="mb-3 flex gap-2" onSubmit={find}>
        <input type="url" required aria-label="Blog or feed URL" placeholder="Paste a blog or feed URL" autoComplete="off"
          className={`${input} flex-1`} value={url} onChange={(e) => setUrl(e.target.value)} />
        <button className={button}>Find feed</button>
      </form>
      <div aria-live="polite" className="mb-8 min-h-6">
        {status}
        {preview && (
          <>
            <strong>{`${preview.data.title} (${preview.data.site_domain})`}</strong>
            <ul className="mt-[.4rem] mb-[.8rem] pl-5 text-muted">
              {preview.data.preview_titles.map((t, i) => <li key={i}>{t}</li>)}
            </ul>
            <button type="button" className={button} disabled={busy} onClick={subscribe}>
              Subscribe to {preview.data.title}
            </button>
          </>
        )}
      </div>
    </>
  );
}
