import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { dayTitle } from "@/components/ui";
import { lastLiveDate } from "@/core/clock";
import { issueOn } from "@/core/posts";
import { db } from "@/server/db";
import { IssuePage } from "@/server/issue-page";

type Props = { params: Promise<{ day: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { day } = await params;
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? { title: dayTitle(day) } : {};
}

export default async function IssueByDate({ params }: Props) {
  const { day } = await params;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day)) || day > lastLiveDate(new Date())) notFound();
  const issue = await issueOn(db(), day);
  if (!issue || issue.status !== "ok") notFound();
  return <IssuePage issue={issue} />;
}
