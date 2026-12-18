import { expect, test } from "vitest";
import { type Candidate, lengthTerm, RANKER_VERSION, rulesScore } from "./rank";

const BASE: Candidate = {
  item_id: 1, source_id: 1, author: null, word_count: 800, is_teaser: false, age_hours: 10,
  source_ups: 0, source_downs: 0, clicks: 0, kind: "article", duration_seconds: null, tags: [],
};
const score = (c: Partial<Candidate>) => rulesScore({ ...BASE, ...c });

test("rules ranker", () => {
  expect(RANKER_VERSION).toBe("rules-v2");
  expect(score({ source_ups: 5 })).toBeGreaterThan(score({ source_downs: 5 }));
  expect(score({ word_count: 1500 })).toBeGreaterThan(score({ word_count: 120 }));
  expect(score({ age_hours: 2 })).toBeGreaterThan(score({ age_hours: 100 }));
  expect(score({ is_teaser: true, word_count: 150 })).toBe(score({ is_teaser: true, word_count: 3000 }));
  expect(score({ word_count: 0 })).toBeGreaterThanOrEqual(0);
  // Same value as the Python RulesRanker for BASE.
  expect(score({})).toBeCloseTo(0.45 * 0.5 + 0.35 * (1 / (1 + Math.exp(-Math.log(800 / 600) * 2))) + 0.2 * Math.exp(-10 / 72), 12);
});

test("video length uses its duration", () => {
  const video = { ...BASE, kind: "video", word_count: 40 };
  expect(lengthTerm({ ...video, duration_seconds: 1800 })).toBeGreaterThan(lengthTerm({ ...video, duration_seconds: 240 }));
  expect(lengthTerm({ ...video, duration_seconds: 600 })).toBe(0.5);
  expect(lengthTerm({ ...video, duration_seconds: null })).toBe(0.5);
  const podcast = { ...BASE, kind: "podcast", word_count: 40 };
  expect(lengthTerm({ ...podcast, duration_seconds: 600 })).toBe(0.5);
  expect(lengthTerm({ ...podcast, duration_seconds: 2700 })).toBe(lengthTerm({ ...video, duration_seconds: 2700 }));
});
