import { issueDateFor } from "../core/clock";
import { connect } from "../core/db";
import { type EmailConfig, emailJob, resendSender, sendDailyEmail } from "../core/email";
import { PoliteClient } from "../core/ingest/http";
import { ingestAll } from "../core/ingest/pipeline";
import { defaultAdapters, preview, seedFromYaml, subscribe } from "../core/ingest/sources";
import { buildIssue } from "../core/issue";
import { parity, report } from "../core/parity";
import { readFileSync } from "node:fs";

// The hawk timers and hand runs: `node dist/jobs.js <command>`. preview and subscribe print JSON.
const USAGE = "usage: jobs.js build [--date YYYY-MM-DD] | email [--job] | ingest [--seed sources.yaml] | seed sources.yaml | preview URL | subscribe URL | parity [--limit 200] [--urls FILE]";

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} must be set`);
  return v;
}

async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  const flag = (name: string) => rest.includes(name);
  const value = (name: string) => rest[rest.indexOf(name) + 1];
  const now = new Date();
  const sql = connect();
  try {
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
      console.log(subject ?? "outside the 07:00-08:00 ET window; not sent");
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
      return [...results.values()].every((r) => typeof r === "number") ? 0 : 1;
    }
    if (cmd === "preview" && rest[0]) {
      const cfg = await preview(rest[0], new PoliteClient(), defaultAdapters());
      console.log(JSON.stringify(cfg ? { found: true, adapter: cfg.adapter, title: cfg.title, site_domain: cfg.siteDomain, preview_titles: cfg.previewTitles } : { found: false }));
      return 0;
    }
    if (cmd === "subscribe" && rest[0]) {
      const s = await subscribe(sql, rest[0], new PoliteClient(), defaultAdapters(), now);
      console.log(JSON.stringify(s ? { id: s.id, title: s.title } : null));
      return 0;
    }
    if (cmd === "parity") {
      // Python and TypeScript extraction on the same pages: the recent article URLs, or one URL per line in --urls.
      const urls = flag("--urls")
        ? readFileSync(value("--urls"), "utf8").split("\n").map((l) => l.trim()).filter(Boolean)
        : (await sql<{ url: string }[]>`SELECT url FROM items WHERE kind = 'article' ORDER BY id DESC LIMIT ${Number(flag("--limit") ? value("--limit") : 200)}`).map((r) => r.url);
      const python = process.env.BUDGIE_PYTHON ?? "/app/.venv/bin/newsletter";
      process.stdout.write(report(await parity(urls, new PoliteClient(), python)));
      return 0;
    }
    console.error(USAGE);
    return 2;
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
