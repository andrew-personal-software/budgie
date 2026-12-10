import { expect, test } from "vitest";
import { extractPage, looksLikeTeaser, parseDatetime, wordCount } from "./extract";
import { fixture } from "./fakeweb";
import { canonicalizeUrl, dedupKey } from "./urls";

const html = (name: string) => new TextDecoder().decode(fixture(name));

test("canonical URLs", () => {
  expect(canonicalizeUrl("https://www.Example.com/Post/?utm_source=x&id=3#frag")).toBe("https://example.com/Post?id=3");
  expect(canonicalizeUrl("https://medium.com/pinterest-engineering/a-post-abc123?source=rss----4c5a5f6279b6---4"))
    .toBe("https://medium.com/pinterest-engineering/a-post-abc123");
  expect(canonicalizeUrl("https://x.com/c?utm_medium=1", "/a/b/")).toBe("https://x.com/a/b");
  expect(canonicalizeUrl("https://www.x.com/")).toBe("https://x.com");
  expect(dedupKey("Hello,  World!", "Jane Doe")).toBe("hello world|jane doe");
  expect(dedupKey("Hello", null)).toBeNull();
});

test("dates: naive is UTC, junk is null", () => {
  expect(parseDatetime("2026-10-25T09:30:00")?.toISOString()).toBe("2026-10-25T09:30:00.000Z");
  expect(parseDatetime("2026-10-25")?.toISOString()).toBe("2026-10-25T00:00:00.000Z");
  expect(parseDatetime("2026-10-25T09:30:00-04:00")?.toISOString()).toBe("2026-10-25T13:30:00.000Z");
  expect(parseDatetime("yesterday")).toBeNull();
});

test("article metadata", () => {
  const ex = extractPage(html("article.html"), "https://summary.example.com/posts/article");
  expect(ex.canonicalLink).toBe("https://summary.example.com/posts/how-we-scaled");
  expect(ex.author).toBe("Ada Lovelace");
  expect(ex.title).toBe("How We Scaled Things");
  expect(ex.publishedAt?.toISOString()).toBe("2026-10-25T09:30:00.000Z");
  expect(wordCount(ex.text)).toBeGreaterThan(300);
  expect(ex.text).not.toContain("Home | About");
  expect(ex.isTeaser).toBe(false);
});

test("teasers", () => {
  expect(extractPage(html("substack_paywalled.html"), "https://x.substack.com/p/big").isTeaser).toBe(true);
  expect(looksLikeTeaser('<div class="paywall">', "few words")).toBe(true);
  expect(looksLikeTeaser("<div>", "few words")).toBe(false);
  expect(looksLikeTeaser('<div class="paywall">', "word ".repeat(700))).toBe(false);
});

test("no date metadata means no date", () => {
  expect(extractPage("<html><body><article><p>Just text.</p></article></body></html>", "https://a.dev/p").publishedAt).toBeNull();
});
