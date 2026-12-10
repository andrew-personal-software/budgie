import { issueDateFor } from "../core/clock";
import { connect } from "../core/db";
import { type EmailConfig, emailJob, resendSender, sendDailyEmail } from "../core/email";
import { buildIssue } from "../core/issue";

// The hawk timers and hand runs: `node dist/jobs.js build [--date YYYY-MM-DD]` and `node dist/jobs.js email [--job]`.
const USAGE = "usage: jobs.js build [--date YYYY-MM-DD] | email [--job]";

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
