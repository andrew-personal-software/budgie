import { afterAll, expect, test } from "vitest";
import { activityDays } from "@/core/activity";
import { listed } from "@/core/lists";
import { pastIssues, sourceArticles } from "@/core/newsletter";
import { activeSources, issuePosts, staleSourceIds, visibleIssue } from "@/core/posts";
import { parseQuery, search } from "@/core/search";
import { DEMO_USER } from "./data";
import { demoDb } from "./db";

const now = new Date();
const sql = demoDb(now);
const viewer = { username: DEMO_USER, owner: true };
afterAll(() => sql.end());

test("the pages' queries find the sample data", { timeout: 30_000 }, async () => {
  const issue = await visibleIssue(sql, now);
  expect(issue).not.toBeNull();
  expect(await issuePosts(sql, issue!.id, "s")).toHaveLength(6);
  expect((await pastIssues(sql, now, issue!.issue_date, 10)).length).toBe(4);
  expect((await listed(sql, viewer, "queue")).length).toBe(3);
  expect((await listed(sql, viewer, "saved")).length).toBe(5);
  expect((await activityDays(sql, viewer, now)).length).toBeGreaterThan(3);
  expect((await activeSources(sql)).length).toBe(16);
  expect(await staleSourceIds(sql, now)).toEqual([]);
  expect((await sourceArticles(sql, 1, 1))?.articles.rows.length).toBe(6);
  const hits = await search(sql, parseQuery("neural network"), 1, now);
  expect(hits?.rows.length).toBeGreaterThan(0);
});

test("the same database until the data would go out of date", () => {
  expect(demoDb(new Date(now.getTime() + 1000))).toBe(sql);
});
