import { issueDateFor } from "./clock";
import type { Sql } from "./db";
import { buildIssue } from "./issue";
import { type Issue, issuePosts, type Post } from "./posts";

const FAILED = "Today's issue failed";
// ET. GitHub runs the job at 11:05 and 12:05 UTC, so one run is near 07:05 ET whatever the season; a run that starts later
// than 09:00 (GitHub is very late) sends nothing.
const EMAIL_HOURS = [7, 9];

export type Sender = (to: string, subject: string, text: string, html: string) => Promise<void>;
export type EmailConfig = { baseUrl: string; linkSecret: string; emailTo: string };

const escape = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");

// Same line as the page's meta line.
const meta = (p: Post) => [p.source, p.author, p.length, p.isTeaser ? "subscribers only" : null].filter(Boolean).join(", ");

const thumbnail = (href: string, src: string | null) =>
  src ? `<a href="${escape(href)}"><img src="${escape(src)}" alt="" width="240" height="135" style="display:block;border-radius:6px"></a>` : "";

/** [subject, text, html]. A "Read at <host>" line, then the posts through their `/e/…` links. With no posts, one line linking the page. */
export function composeDailyEmail(issue: Issue | null, posts: Post[], baseUrl: string): [string, string, string] {
  const root = baseUrl.replace(/\/+$/, "");
  const link = `${root}/`;
  if (!issue || issue.status !== "ok") {
    const line = `${FAILED}: ${issue ? issue.error || "unknown error" : "no issue was built"}.`;
    return [FAILED, `${line} ${link}`, `<p>${escape(line)} <a href="${escape(link)}">${escape(link)}</a></p>`];
  }
  if (!posts.length) {
    const subject = "No new posts today";
    return [subject, `${subject}. ${link}`, `<p>${subject}. <a href="${escape(link)}">${escape(link)}</a></p>`];
  }
  const subject = posts.length === 1 ? "Today's 1 post is ready" : `Today's ${posts.length} posts are ready`;
  const host = URL.canParse(root) ? new URL(root).host : root;
  const text = `Read at ${host}: ${link}\n\n` + posts.map((p) =>
    `${p.title}\n${meta(p)}\n${root}${p.emailHref}` + (p.readerEmailHref ? `\nRead on budgie: ${root}${p.readerEmailHref}` : "")).join("\n\n");
  const html = `<p>Read at <a href="${escape(link)}">${escape(host)}</a></p>` + posts.map((p) =>
    `<p>${thumbnail(root + p.emailHref, p.thumbnailUrl)}<a href="${escape(root + p.emailHref)}">${escape(p.title)}</a><br>` +
    `<span style="color:#5B6B7A">${escape(meta(p))}</span>` +
    (p.readerEmailHref ? ` · <a href="${escape(root + p.readerEmailHref)}">Read on budgie</a>` : "") + `</p>`).join("");
  return [subject, text, html];
}

export async function sendDailyEmail(db: Sql, day: string, send: Sender, cfg: EmailConfig): Promise<string> {
  const [issue] = await db<Issue[]>`SELECT id, issue_date::text AS issue_date, status, error FROM issues WHERE issue_date = ${day}`;
  const posts = issue?.status === "ok" ? await issuePosts(db, issue.id, cfg.linkSecret) : [];
  const [subject, text, html] = composeDailyEmail(issue ?? null, posts, cfg.baseUrl);
  await send(cfg.emailTo, subject, text, html);
  if (issue) await db`UPDATE issues SET emailed_at = now() WHERE id = ${issue.id}`;
  return subject;
}

/** The scheduled run: builds today's issue if it is missing or failed, then sends it once. Outside 07:00-09:00 ET it does nothing. */
export async function emailJob(db: Sql, now: Date, send: Sender, cfg: EmailConfig): Promise<string | null> {
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(now));
  if (hour < EMAIL_HOURS[0] || hour >= EMAIL_HOURS[1]) return null;
  const today = issueDateFor(now);
  await buildIssue(db, today, now);
  const [sent] = await db`SELECT 1 FROM issues WHERE issue_date = ${today} AND emailed_at IS NOT NULL`;
  if (sent) return null;
  return sendDailyEmail(db, today, send, cfg);
}

export function resendSender(apiKey: string, from: string): Sender {
  return async (to, subject, text, html) => {
    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, text, html }),
    });
    if (!resp.ok) throw new Error(`resend ${resp.status}: ${await resp.text()}`);
  };
}
