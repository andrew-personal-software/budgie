// Sources no adapter can read: probe them, file a Sparrow task with the report, and
// track them under `pending:` in sources.yaml until a rule is found.
import { execFile } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { parse } from "yaml";
import type { Adapter, SourceConfig } from "./base";
import { parseDocument } from "./extract";
import { FetchError, type PoliteClient } from "./http";
import { domainOf } from "./urls";

export const SPARROW_PROJECT = "BUDGIE"; // this repo's Sparrow project; task keys look like BUDGIE-7
const SAMPLE_LINKS = 40;
const FEW_LINKS = 5;

const nextSteps = (url: string) => `
Next steps:
- Read the links above and find the pattern that only posts match.
- Move the entry from \`pending:\` to \`sources:\` in sources.yaml, keeping the ticket:
    - url: ${url}
      adapter: listing
      include: ^/blog/   # a regex on the link path
      ticket: <this task's key, e.g. BUDGIE-7>
- Run \`pnpm budgie seed sources.yaml\` on a scratch DB and check the post titles it prints.
- If no rule works (e.g. the page is built by JavaScript), note it here and leave it pending.
`;

export type Probe = { url: string; found: SourceConfig | null; report: string };

async function pageSummary(url: string, client: PoliteClient): Promise<string[]> {
  let r;
  try {
    r = await client.get(url);
  } catch (e) {
    if (e instanceof FetchError) return [`Page: ${e.name}: ${e.message}`];
    throw e;
  }
  const lines = [`Page: HTTP ${r.status}, ${r.bytes.length} bytes, final URL ${r.url}`];
  if (r.status !== 200) return [...lines, "The site refused or failed the request; no adapter can read it as it is."];
  const host = domainOf(r.url);
  const paths = new Map<string, string>();
  for (const a of parseDocument(r.text).querySelectorAll("a")) {
    let target: URL;
    try {
      target = new URL((a.getAttribute("href") ?? "").trim(), r.url);
    } catch {
      continue;
    }
    if (["http:", "https:"].includes(target.protocol) && domainOf(target.href) === host && !paths.has(target.pathname)) {
      paths.set(target.pathname, (a.textContent ?? "").split(/\s+/).filter(Boolean).join(" ").slice(0, 60));
    }
  }
  lines.push(`Same-site links: ${paths.size}`);
  if (paths.size < FEW_LINKS) lines.push("Few links: the page may be built by JavaScript, which no adapter can read.");
  lines.push(...[...paths].slice(0, SAMPLE_LINKS).map(([p, t]) => `  ${p}  ${t}`));
  if (paths.size > SAMPLE_LINKS) lines.push(`  … ${paths.size - SAMPLE_LINKS} more`);
  return lines;
}

/** Asks every adapter about `url`, and lists the page's own links for writing a rule. */
export async function probe(url: string, client: PoliteClient, adapters: Adapter[]): Promise<Probe> {
  const lines = [`URL: ${url}`, "", "Adapters:"];
  let found: SourceConfig | null = null;
  for (const a of adapters) {
    try {
      const cfg = await a.discover(url, client);
      lines.push(cfg ? `- ${a.name}: found ${cfg.title} (${cfg.previewTitles.join("; ")})` : `- ${a.name}: nothing found`);
      found ??= cfg;
    } catch (e) {
      lines.push(`- ${a.name}: error ${e instanceof Error ? `${e.name}: ${e.message}` : e}`); // a diagnostic: report every failure
    }
  }
  return { url, found, report: [...lines, "", ...(await pageSummary(url, client))].join("\n") };
}

export type Run = (cmd: string[], input: string) => Promise<string>;

const runCommand: Run = (cmd, input) =>
  new Promise((resolve, reject) => {
    const child = execFile(cmd[0], cmd.slice(1), (err, stdout) => (err ? reject(err) : resolve(stdout)));
    child.stdin?.end(input);
  });

/** Creates a Sparrow task holding the probe report; returns its key. A `parent` must be in the same project. */
export async function createTicket(result: Probe, project: string, sparrow: string, parent: string | null = null, run: Run = runCommand): Promise<string> {
  const title = `no feed found for ${domainOf(result.url)}${new URL(result.url).pathname.replace(/\/+$/, "")}`;
  const cmd = [sparrow, "create", "--json", "--title", title, "--project", project, "--body", "-", ...(parent ? ["--parent", parent] : [])];
  return String(JSON.parse(await run(cmd, `${result.report}\n${nextSteps(result.url)}`)).id);
}

export function pendingTicket(path: string, url: string): string | null {
  const pending: { url?: string; ticket?: unknown }[] = parse(readFileSync(path, "utf8"))?.pending ?? [];
  const hit = pending.find((e) => e?.url === url);
  return hit ? String(hit.ticket) : null;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Appends `url` to `pending:` (kept last in the file) and drops it from `sources:` if it is a plain entry. Edits text, so comments survive. */
export function trackPending(path: string, url: string, ticket: string): void {
  let text = readFileSync(path, "utf8").replace(new RegExp(`^[ \\t]*-[ \\t]+${escapeRe(url)}[ \\t]*\\n`, "m"), "");
  const topKeys = [...text.matchAll(/^([A-Za-z_]+):/gm)].map((m) => m[1]);
  if (!topKeys.includes("pending")) {
    text = text.replace(/\n+$/, "") + "\n\n# Sources no adapter can read yet. Each has a Sparrow ticket.\npending:\n";
  } else if (topKeys.at(-1) !== "pending") {
    throw new Error(`${path}: keep \`pending:\` as the last section so entries can be appended`);
  }
  writeFileSync(path, text.replace(/\n+$/, "") + `\n  - url: ${url}\n    ticket: ${ticket}\n`);
  if (pendingTicket(path, url) !== ticket) throw new Error(`${path}: could not add ${url} to pending`);
}
