import { headers } from "next/headers";
import { IssueView } from "@/components/IssueView";
import { recordPageView } from "@/core/feedback";
import { type Issue, issuePosts } from "@/core/posts";
import { db } from "./db";
import { env } from "./env";
import { currentOwner } from "./owner";

export async function IssuePage({ issue }: { issue: Issue | null }) {
  const owner = await currentOwner();
  if (issue && owner) await recordPageView(db(), issue.id, (await headers()).get("user-agent"), new Date());
  const posts = issue ? await issuePosts(db(), issue.id, env.linkSecret) : [];
  return <IssueView issue={issue} posts={posts} owner={owner} />;
}
