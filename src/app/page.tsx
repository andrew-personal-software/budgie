import { visibleIssue } from "@/core/posts";
import { db } from "@/server/db";
import { IssuePage } from "@/server/issue-page";

export const dynamic = "force-dynamic";

export default async function Today() {
  return <IssuePage issue={await visibleIssue(db(), new Date())} landing />;
}
