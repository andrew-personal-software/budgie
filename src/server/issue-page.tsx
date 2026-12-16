import { headers } from "next/headers";
import { IssueView } from "@/components/IssueView";
import { recordPageView } from "@/core/feedback";
import { doneItems } from "@/core/cards";
import { listed, listsOf } from "@/core/lists";
import { pastIssues } from "@/core/newsletter";
import { type Issue, issuePosts, unfinishedReads } from "@/core/posts";
import { readingPositions } from "@/core/progress";
import { db } from "./db";
import { env } from "./env";
import { currentViewer } from "./owner";

/** `landing` is the landing page: the viewer's unfinished reader posts and Queue above the issue, and a button for past days under it. */
export async function IssuePage({ issue, landing = false }: { issue: Issue | null; landing?: boolean }) {
  const viewer = await currentViewer();
  const owner = viewer?.owner ?? false;
  const now = new Date();
  if (issue && owner) await recordPageView(db(), issue.id, (await headers()).get("user-agent"), now);
  const posts = issue ? await issuePosts(db(), issue.id, env.linkSecret) : [];
  const unfinished = landing && viewer ? await unfinishedReads(db(), viewer.username) : [];
  const firstPast = landing && issue ? ((await pastIssues(db(), now, issue.issue_date, 1))[0] ?? null) : null;
  const ids = [...posts, ...unfinished].map((p) => p.itemId);
  const positions = viewer ? await readingPositions(db(), viewer.username, ids) : new Map<number, number>();
  const lists = viewer ? await listsOf(db(), viewer.username, ids) : null;
  const queue = landing && viewer ? await listed(db(), viewer, "queue") : [];
  const done = viewer ? await doneItems(db(), viewer, posts.map((p) => p.itemId)) : new Set<number>();
  return <IssueView issue={issue} posts={posts} unfinished={unfinished} positions={positions} lists={lists} queue={queue} done={done} landing={landing}
    firstPast={firstPast} />;
}
