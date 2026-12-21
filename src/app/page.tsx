import { IssueView } from "@/components/IssueView";
import { visibleIssue } from "@/core/posts";
import { DEMO, demoLanding } from "@/demo/data";
import { db } from "@/server/db";
import { IssuePage } from "@/server/issue-page";

export const dynamic = "force-dynamic";

export default async function Today() {
  if (DEMO) return <IssueView {...demoLanding()} landing />;
  return <IssuePage issue={await visibleIssue(db(), new Date())} landing />;
}
