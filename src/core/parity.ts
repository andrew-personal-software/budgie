import { execFile } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { extractPage, wordCount } from "./ingest/extract";
import { FetchError, type PoliteClient, raiseForStatus } from "./ingest/http";

// Extraction parity: the Python (trafilatura) and TypeScript extractors on the same HTML.
export type Fields = { title: string | null; author: string | null; published_at: string | null; word_count: number };
export type Row = { url: string; py: Fields; ts: Fields; title: boolean; author: boolean; date: boolean; words: boolean };

const norm = (s: string | null) => (s ?? "").toLowerCase().split(/\s+/).filter(Boolean).join(" ");
const day = (s: string | null) => (s ? new Date(s).toISOString().slice(0, 10) : null);

export function compare(url: string, py: Fields, ts: Fields): Row {
  const max = Math.max(py.word_count, ts.word_count);
  return {
    url, py, ts,
    title: norm(py.title) === norm(ts.title),
    author: norm(py.author) === norm(ts.author),
    date: day(py.published_at) === day(ts.published_at),
    words: max === 0 || Math.abs(py.word_count - ts.word_count) / max <= 0.2,
  };
}

const FIELDS = ["title", "author", "date", "words"] as const;

export function report(rows: Row[], worst = 20): string {
  const lines = [`# Extraction parity (${rows.length} pages)`, "", "| field | agree | rate |", "|---|---|---|"];
  for (const f of FIELDS) {
    const n = rows.filter((r) => r[f]).length;
    lines.push(`| ${f} | ${n}/${rows.length} | ${rows.length ? Math.round((100 * n) / rows.length) : 0}% |`);
  }
  const bad = rows.map((r) => ({ r, misses: FIELDS.filter((f) => !r[f]) })).filter((x) => x.misses.length)
    .sort((a, b) => b.misses.length - a.misses.length).slice(0, worst);
  lines.push("", `## Worst ${bad.length}`, "", "| url | differs | Python | TypeScript |", "|---|---|---|---|");
  const show = (f: Fields) => `${f.title ?? "—"} / ${f.author ?? "—"} / ${day(f.published_at) ?? "—"} / ${f.word_count}w`.replace(/\|/g, "\\|");
  for (const { r, misses } of bad) lines.push(`| ${r.url} | ${misses.join(", ")} | ${show(r.py)} | ${show(r.ts)} |`);
  return lines.join("\n") + "\n";
}

const run = promisify(execFile);

/** Fetches each URL once, extracts it both ways, and compares. Pages that fail to load are skipped. */
export async function parity(urls: string[], client: PoliteClient, python: string): Promise<Row[]> {
  const dir = mkdtempSync(join(tmpdir(), "budgie-parity-"));
  const pages: { url: string; file: string; content_type: string | null; ts: Fields }[] = [];
  for (const [i, url] of urls.entries()) {
    let r: Awaited<ReturnType<PoliteClient["get"]>>;
    try {
      r = raiseForStatus(await client.get(url));
    } catch (e) {
      if (e instanceof FetchError) continue;
      throw e;
    }
    const file = join(dir, `${i}.html`);
    writeFileSync(file, r.bytes); // raw bytes: Python decodes them itself, as its ingest would
    const ex = extractPage(r.text, r.url);
    pages.push({ url: r.url, file, content_type: r.headers.get("content-type"), ts: { title: ex.title, author: ex.author, published_at: ex.publishedAt?.toISOString() ?? null, word_count: wordCount(ex.text) } });
  }
  const manifest = join(dir, "manifest.json");
  writeFileSync(manifest, JSON.stringify(pages.map(({ url, file, content_type }) => ({ url, file, content_type }))));
  const { stdout } = await run(python, ["extract-json", manifest], { maxBuffer: 64 << 20, timeout: 600_000 });
  const py = JSON.parse(stdout) as Record<string, Fields>;
  return pages.filter((p) => py[p.url]).map((p) => compare(p.url, py[p.url], p.ts));
}
