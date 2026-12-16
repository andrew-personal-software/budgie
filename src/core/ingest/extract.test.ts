import { expect, test } from "vitest";
import { extractPage, firstImage, looksLikeTeaser, parseDatetime, wordCount } from "./extract";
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

test("authors are joined with semicolons, without titles or emails", async () => {
  const { cleanAuthors } = await import("./extract");
  expect(cleanAuthors(["Henrik (Henok) Lindström (PM), Divita Vohra and Sam Kronick <>"])).toBe("Henrik Lindström; Divita Vohra; Sam Kronick");
  expect(cleanAuthors(["", " "])).toBeNull();
});

test("dates the page shows: <time>, a date element, or the URL", () => {
  const at = (html: string, url = "https://a.dev/p") => extractPage(`<html><body><article><p>Text.</p>${html}</article></body></html>`, url).publishedAt?.toISOString();
  expect(at('<time datetime="2026-12-09">December 9</time>')).toBe("2026-12-09T00:00:00.000Z");
  expect(at('<div class="post-date">Nov 19, 2026</div>')).toBe("2026-11-19T00:00:00.000Z");
  expect(at("", "https://a.dev/2026/10/11/picks/")).toBe("2026-10-11T00:00:00.000Z");
});

test("URL dates with dashes; tag lines are not authors", async () => {
  const { cleanAuthors } = await import("./extract");
  expect(extractPage("<html><body><p>Text.</p></body></html>", "https://www.beren.io/2026-12-01-Editable-Minds/").publishedAt?.toISOString())
    .toBe("2026-12-01T00:00:00.000Z");
  expect(cleanAuthors(["#rss · #atom · #feeds"])).toBeNull();
});

test("an organization in JSON-LD is not an author", () => {
  const ld = (author: unknown) =>
    `<html><head><script type="application/ld+json">${JSON.stringify({ "@type": "Article", author })}</script></head><body><p>x</p></body></html>`;
  expect(extractPage(ld({ "@type": "Organization", name: "Anthropic" }), "https://a.dev/p").author).toBeNull();
  expect(extractPage(ld([{ "@type": "Person", name: "Ada" }, { "@type": "Organization", name: "Acme" }]), "https://a.dev/p").author).toBe("Ada");
});

test("html: Readability's article, or null when it finds none", () => {
  const ex = extractPage(html("article.html"), "https://summary.example.com/posts/article");
  expect(ex.html).toContain("<p>");
  expect(ex.html).toContain("Distributed systems fail");
  expect(ex.html).not.toContain("Home | About");
  const nav = "<html><body><nav>Home</nav></body></html>";
  expect(extractPage(nav, "https://a.dev/p").html).toBeNull();
  expect(extractPage(nav, "https://a.dev/p").text).toBe("Home");
  expect(extractPage(nav, "https://a.dev/p").htmlReason).toBe("no article found");
  expect(extractPage(html("article.html"), "https://summary.example.com/posts/article").htmlReason).toBeNull();
});

test("html: the page's description goes first when the page shows it outside the article", () => {
  const body = `<p>${"Article words that make Readability pick this block. ".repeat(40)}</p>`;
  const note = "This post is part of a pair about after-hours projects. See also: the other one.";
  const page = (head: string, outside: string) =>
    extractPage(`<html><head>${head}</head><body><main><div class="note"><div><p>${outside}</p></div></div><div><article>${body}${body}</article></div></main></body></html>`, "https://a.dev/p").html!;
  const ld = `<script type="application/ld+json">${JSON.stringify({ "@type": "BlogPosting", description: note })}</script>`;
  expect(page(ld, note.replace("the other one", '<a href="/q">the other one</a>'))).toMatch(/^<p>This post is part of a pair.*<a href="\/q">the other one<\/a>/);
  expect(page(`<meta name="description" content="${note}">`, note)).toMatch(/^<p>This post/);
  expect(page(ld, "Something else entirely, shown above the article here.")).not.toContain("part of a pair");
  expect(page(`<meta name="description" content="Too short to trust">`, "Too short to trust")).not.toContain("Too short");
});

test("page image: og:image, then twitter:image, resolved; non-http is null", () => {
  const page = (head: string) => extractPage(`<html><head>${head}</head><body><p>Hi.</p></body></html>`, "https://x.com/p/");
  expect(page('<meta property="og:image" content="/a.png">').image).toBe("https://x.com/a.png");
  expect(page('<meta name="twitter:image" content="https://cdn.x.com/b.jpg">').image).toBe("https://cdn.x.com/b.jpg");
  expect(page('<meta property="og:image" content="data:image/png;base64,AA">').image).toBeNull();
  expect(page("").image).toBeNull();
});

test("first image in HTML, resolved", () => {
  expect(firstImage('<p><img src="b.jpg"></p>', "https://x.com/p/")).toBe("https://x.com/p/b.jpg");
  expect(firstImage("<p>none</p>", "https://x.com/p/")).toBeNull();
  expect(firstImage(null, "https://x.com/p/")).toBeNull();
});

test("first image skips tracking pixels", () => {
  const pixel = '<img src="https://medium.com/_/stat?event=post.clientViewed" width="1" height="1">';
  expect(firstImage(`<p>Text</p>${pixel}`, "https://x.com/")).toBeNull();
  expect(firstImage('<img src="https://pixel.wp.com/b.gif?v=1"><img src="/real.png">', "https://x.com/")).toBe("https://x.com/real.png");
  expect(firstImage(`${pixel}<img src="/real.png" width="600">`, "https://x.com/")).toBe("https://x.com/real.png");
});
