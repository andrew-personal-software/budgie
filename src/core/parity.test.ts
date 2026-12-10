import { expect, test } from "vitest";
import { compare, report } from "./parity";

const row = (o: Partial<Parameters<typeof compare>[1]> = {}) =>
  ({ title: "How We Scaled", author: "Ada", published_at: "2026-10-25T09:30:00+00:00", word_count: 1000, ...o });

test("fields agree on title, author, same day and word count within 20%", () => {
  expect(compare("u", row(), row({ title: "how we  scaled", published_at: "2026-10-25T23:00:00Z", word_count: 1190 }))).toMatchObject(
    { title: true, author: true, date: true, words: true });
  expect(compare("u", row(), row({ author: null, published_at: null, word_count: 700 }))).toMatchObject(
    { author: false, date: false, words: false });
  expect(compare("u", row({ author: null, published_at: null, word_count: 0 }), row({ author: null, published_at: null, word_count: 0 })))
    .toMatchObject({ author: true, date: true, words: true });
});

test("the report has per-field agreement and the worst rows", () => {
  const md = report([compare("a", row(), row()), compare("b", row(), row({ title: "Other", author: "Bob" }))]);
  expect(md).toContain("| title | 1/2 | 50% |");
  expect(md).toContain("| author | 1/2 | 50% |");
  expect(md).toContain("| b |");
  expect(md).not.toContain("| a |");
});
