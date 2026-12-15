import type { Metadata } from "next";
import { dayTitle } from "@/components/ui";
import { visibleIssue } from "@/core/posts";
import { db } from "@/server/db";
import { IssuePage } from "@/server/issue-page";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const issue = await visibleIssue(db(), new Date());
  return issue ? { title: dayTitle(issue.issue_date) } : {};
}

export default async function Today() {
  return <IssuePage issue={await visibleIssue(db(), new Date())} continueReading />;
}
