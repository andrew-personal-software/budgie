import { expect, test } from "vitest";
import { decode } from "./http";
import { parseFeed } from "./rss";

const latin1 = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));

test("bodies decode by the header charset, then the document's own declaration", () => {
  expect(decode(latin1("caf\xe9"), "text/html; charset=windows-1252")).toBe("café");
  expect(decode(latin1('<html><head><meta charset="iso-8859-1"></head>caf\xe9'), "text/html")).toContain("café");
  expect(decode(latin1('<meta http-equiv="Content-Type" content="text/html; charset=windows-1252">caf\xe9'), null)).toContain("café");
  expect(decode(new TextEncoder().encode("café"), null)).toBe("café");
  expect(decode(new TextEncoder().encode("café"), "text/html; charset=bogus")).toBe("café");
});

test("feeds honor their XML encoding", () => {
  const xml = latin1('<?xml version="1.0" encoding="ISO-8859-1"?><rss version="2.0"><channel><title>Caf\xe9</title><item><title>\xc9t\xe9</title><link>https://a.dev/1</link></item></channel></rss>');
  const feed = parseFeed(xml);
  expect(feed?.title).toBe("Café");
  expect(feed?.entries[0].title).toBe("Été");
});
