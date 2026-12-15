import { expect, test } from "vitest";
import { FakeWeb } from "./fakeweb";
import { findIcon } from "./icon";

const home = (links: string) => `<html><head>${links}</head><body>Hi</body></html>`;

test("icon: prefers apple-touch-icon, resolved against the homepage", async () => {
  const web = new FakeWeb({ "https://x.com/": home('<link rel="icon" href="/f.png"><link rel="apple-touch-icon" href="/t.png">') });
  expect(await findIcon("https://x.com/blog/feed.xml", web.client())).toBe("https://x.com/t.png");
});

test("icon: rel icon or shortcut icon", async () => {
  const web = new FakeWeb({
    "https://x.com/": home('<link rel="shortcut icon" href="img/s.ico">'),
    "https://y.com/": home('<link rel="icon" sizes="32x32" href="https://cdn.y.com/i.png">'),
  });
  expect(await findIcon("https://x.com/", web.client())).toBe("https://x.com/img/s.ico");
  expect(await findIcon("https://y.com/a", web.client())).toBe("https://cdn.y.com/i.png");
});

test("icon: falls back to /favicon.ico when it exists", async () => {
  const web = new FakeWeb({ "https://x.com/": home(""), "https://x.com/favicon.ico": { status: 200, body: "ico", headers: { "content-type": "image/x-icon" } } });
  expect(await findIcon("https://x.com/", web.client())).toBe("https://x.com/favicon.ico");
  expect(await findIcon("https://z.com/", new FakeWeb({ "https://z.com/": home("") }).client())).toBeNull();
});

test("icon: a failing homepage never throws", async () => {
  const web = new FakeWeb({ "https://x.com/": { status: 500 } });
  expect(await findIcon("https://x.com/", web.client())).toBeNull();
  expect(await findIcon("not a url", web.client())).toBeNull();
});

test("icon: the largest declared icon wins among rel=icon", async () => {
  const web = new FakeWeb({ "https://x.com/": home('<link rel="icon" sizes="16x16" href="/16.png"><link rel="icon" sizes="192x192" href="/192.png"><link rel="icon" sizes="32x32" href="/32.png">') });
  expect(await findIcon("https://x.com/", web.client())).toBe("https://x.com/192.png");
});

test("icon: a blocked homepage tries /apple-touch-icon.png, then /favicon.ico, images only", async () => {
  const img = (type: string) => ({ status: 200, body: "img", headers: { "content-type": type } });
  const web = new FakeWeb({ "https://x.com/": { status: 403 }, "https://x.com/apple-touch-icon.png": img("image/png"), "https://x.com/favicon.ico": img("image/x-icon") });
  expect(await findIcon("https://x.com/", web.client())).toBe("https://x.com/apple-touch-icon.png");
  const soft404 = new FakeWeb({ "https://y.com/": { status: 403 }, "https://y.com/apple-touch-icon.png": img("text/html"), "https://y.com/favicon.ico": img("text/html") });
  expect(await findIcon("https://y.com/", soft404.client())).toBeNull();
});
