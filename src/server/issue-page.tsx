import { headers } from "next/headers";
import { IssueView } from "@/components/IssueView";
import { recordPageView } from "@/core/feedback";
import { type Issue, issuePosts, unfinishedReads } from "@/core/posts";
import { readingPositions } from "@/core/progress";
import { db } from "./db";
import { env } from "./env";
import { currentViewer } from "./owner";

/** `continueReading` adds the viewer's unfinished reader posts above the issue (the landing page only). */
export async function IssuePage({ issue, continueReading = false }: { issue: Issue | null; continueReading?: boolean }) {
  const viewer = await currentViewer();
  const owner = viewer?.owner ?? false;
  if (issue && owner) await recordPageView(db(), issue.id, (await headers()).get("user-agent"), new Date());
  const posts = issue ? await issuePosts(db(), issue.id, env.linkSecret) : [];
  const unfinished = continueReading && viewer ? await unfinishedReads(db(), viewer.username) : [];
  const positions = viewer ? await readingPositions(db(), viewer.username, posts.map((p) => p.itemId)) : new Map<number, number>();
  return <IssueView issue={issue} posts={posts} owner={owner} unfinished={unfinished} positions={positions} />;
}
