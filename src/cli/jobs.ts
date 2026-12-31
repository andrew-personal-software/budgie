import { issueDateFor } from "../core/clock";
import { connect, type Sql } from "../core/db";
import { type EmailConfig, emailJob, resendSender, sendDailyEmail } from "../core/email";
import { PoliteClient } from "../core/ingest/http";
import { ingestAll, ingestExitCode } from "../core/ingest/pipeline";
import { defaultAdapters, preview, seedFromYaml, subscribe } from "../core/ingest/sources";
import { createTicket, pendingTicket, probe, SPARROW_PROJECT, trackPending } from "../core/ingest/triage";
import { buildIssue } from "../core/issue";
import { Inference } from "../core/tags/client";
import { addTag, tagJob, tagsReport } from "../core/tags/tags";
import { addUser, listUsers, removeUser } from "../core/users";

// The GitHub Actions jobs (.github/workflows/jobs.yml) and hand runs: `node dist/jobs.js <command>` (on the laptop: `pnpm budgie <command>`).
const USAGE = `usage: jobs.js <command>
  build [--date YYYY-MM-DD]     build an issue (safe to re-run; replaces a failed one)
  email [--job]                 send today's email (--job: the schedule; builds a missing issue, sends once, 07:00-09:00 ET)
  ingest [--seed sources.yaml]  fetch new posts (--seed: first subscribe to new entries, without reactivating)
  seed sources.yaml             subscribe to every entry (brings back unsubscribed sources)
  preview URL | subscribe URL   find a source's feed, or subscribe to it (JSON out)
  ticket URL... [--sources sources.yaml] [--project BUDGIE] [--parent BUDGIE-N] [--sparrow sparrow]
                                file a Sparrow task for each URL no adapter can read, and add it to pending:
  tag [--all]                   LLM tags for untagged articles (newest 100; --all: every one). Needs INFERENCE_URL
  tags report                   free tags the LLM mapped to none, by posts: candidates for new list tags
  tags add TAG                  add a list tag; rebuilds item_tags, the next tag run re-asks the none aliases
  user add NAME [--owner]       make a user, or give one a new token (prints the token: send it to them)
  user remove NAME | user list  take a user away (signed-in browsers stay in until SESSION_SECRET changes), or list them`;

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} must be set`);
  return v;
}

async function ticket(args: string[]): Promise<number> {
  const opt = (name: string, fallback: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
  const valued = new Set(["--sources", "--project", "--parent", "--sparrow"]);
  const urls = args.filter((a, i) => !a.startsWith("--") && !valued.has(args[i - 1]));
  const sources = opt("--sources", "sources.yaml");
  const sparrow = opt("--sparrow", process.env.SPARROW_BIN ?? "sparrow");
  const client = new PoliteClient();
  const adapters = defaultAdapters();
  for (const url of urls) {
    const existing = pendingTicket(sources, url);
    if (existing) {
      console.log(`skip    ${url} (already pending: ${existing})`);
      continue;
    }
    const result = await probe(url, client, adapters);
    if (result.found) {
      console.log(`found   ${url} -> ${result.found.adapter}: ${result.found.title} (not ticketed; add it to sources)`);
      continue;
    }
    const key = await createTicket(result, opt("--project", SPARROW_PROJECT), sparrow, args.includes("--parent") ? opt("--parent", "") : null);
    trackPending(sources, url, key);
    console.log(`ticket  ${url} -> ${key} (added to pending in ${sources})`);
  }
  return 0;
}

async function withDb(cmd: string, rest: string[], sql: Sql): Promise<number> {
  const flag = (name: string) => rest.includes(name);
  const value = (name: string) => rest[rest.indexOf(name) + 1];
  const now = new Date();
  if (cmd === "build") {
    const day = flag("--date") ? value("--date") : issueDateFor(now);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day ?? "")) throw new Error(USAGE);
    const issue = await buildIssue(sql, day, now);
    console.log(`issue ${issue.issue_date}: ${issue.status}${issue.error ? " " + issue.error : ""}`);
    return issue.status === "ok" ? 0 : 1;
  }
  if (cmd === "email") {
    const send = resendSender(env("RESEND_API_KEY"), env("EMAIL_FROM"));
    const cfg: EmailConfig = { baseUrl: env("BASE_URL"), linkSecret: env("LINK_SIGNING_SECRET"), emailTo: env("EMAIL_TO") };
    const subject = flag("--job") ? await emailJob(sql, now, send, cfg) : await sendDailyEmail(sql, issueDateFor(now), send, cfg);
    console.log(subject ?? "outside 07:00-09:00 ET, or already sent today; not sent");
    return 0;
  }
  if (cmd === "ingest" || cmd === "seed") {
    const client = new PoliteClient();
    const adapters = defaultAdapters();
    const path = cmd === "seed" ? rest[0] : flag("--seed") ? value("--seed") : null;
    if (cmd === "seed" && !path) throw new Error(USAGE);
    if (path) {
      const seeded = await seedFromYaml(sql, path, client, adapters, now, cmd === "seed");
      for (const [url, s] of seeded) console.log(s ? `ok      ${url} -> ${s.adapter}: ${s.title}` : `FAILED  ${url} (no feed found)`);
      if (cmd === "seed") return seeded.every(([, s]) => s) ? 0 : 1;
    }
    const results = await ingestAll(sql, client, new Map(adapters.map((a) => [a.name, a])), now);
    const titles = new Map((await sql<{ id: number; title: string }[]>`SELECT id, title FROM sources`).map((r) => [r.id, r.title]));
    for (const [id, r] of results) console.log(`${typeof r === "number" ? "ok     " : "FAILED "} ${titles.get(id)}: ${r}`);
    // Alerts (non-zero exit) only when every source failed; a thrown error (DB down, crash) exits 1 via main().
    return ingestExitCode(results);
  }
  if (cmd === "tag") {
    return tagJob(sql, Inference.fromEnv(), { now, model: process.env.INFERENCE_MODEL ?? "gemma-4-12b-it-qat-q4_0", all: flag("--all") });
  }
  if (cmd === "tags" && rest[0] === "report") {
    for (const r of await tagsReport(sql)) console.log(`${String(r.posts).padStart(4)}  ${r.free_tag}`);
    return 0;
  }
  if (cmd === "tags" && rest[0] === "add" && rest[1]) {
    const r = await addTag(sql, rest.slice(1).join(" "), now);
    console.log(`added "${r.tag}"; ${r.reopened} none aliases will be asked again on the next tag run`);
    return 0;
  }
  if (cmd === "user" && rest[0] === "add" && rest[1]) {
    console.log(await addUser(sql, rest[1], flag("--owner")));
    return 0;
  }
  if (cmd === "user" && rest[0] === "remove" && rest[1]) {
    if (await removeUser(sql, rest[1])) return 0;
    console.error(`no user ${rest[1]}`);
    return 1;
  }
  if (cmd === "user" && rest[0] === "list") {
    for (const u of await listUsers(sql)) console.log(`${u.username}${u.owner ? " (owner)" : ""}`);
    return 0;
  }
  if (cmd === "subscribe" && rest[0]) {
    const s = await subscribe(sql, rest[0], new PoliteClient(), defaultAdapters(), now);
    console.log(JSON.stringify(s ? { id: s.id, title: s.title } : null));
    return 0;
  }
  console.error(USAGE);
  return 2;
}

async function main([cmd, ...rest]: string[]): Promise<number> {
  if (cmd === "ticket") return ticket(rest);
  if (cmd === "preview" && rest[0]) {
    const cfg = await preview(rest[0], new PoliteClient(), defaultAdapters());
    console.log(JSON.stringify(cfg ? { found: true, adapter: cfg.adapter, title: cfg.title, site_domain: cfg.siteDomain, preview_titles: cfg.previewTitles } : { found: false }));
    return 0;
  }
  const sql = connect();
  try {
    return await withDb(cmd, rest, sql);
  } finally {
    await sql.end();
  }
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  },
);
