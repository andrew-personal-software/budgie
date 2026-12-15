import { expect, test } from "vitest";
import { FakeWeb, type Route } from "./fakeweb";
import { findIcon, imageSize } from "./icon";

const home = (links: string) => `<html><head>${links}</head><body>Hi</body></html>`;
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
/** Just enough PNG for its size: signature and IHDR. */
const pngBytes = (w: number, h = w) => new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, ...u32(w), ...u32(h)]);
/** An ICO directory with one entry per size (0 means 256). */
const icoBytes = (sizes: number[]) =>
  new Uint8Array([0, 0, 1, 0, sizes.length, 0, ...sizes.flatMap((s) => [s % 256, s % 256, ...new Array(14).fill(0)])]);
const png = (w: number): Route => ({ status: 200, body: pngBytes(w), headers: { "content-type": "image/png" } });
const ico = (sizes: number[]): Route => ({ status: 200, body: icoBytes(sizes), headers: { "content-type": "image/x-icon" } });

test("imageSize: the largest side of PNG, ICO, GIF, JPEG, WebP; SVG scales to any size", () => {
  expect(imageSize(pngBytes(180, 120))).toBe(180);
  expect(imageSize(icoBytes([16, 32, 48]))).toBe(48);
  expect(imageSize(icoBytes([16, 256]))).toBe(256);
  expect(imageSize(new Uint8Array([71, 73, 70, 56, 57, 97, 64, 0, 32, 0]))).toBe(64);
  expect(imageSize(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 0, 100, 0, 200]))).toBe(200);
  const vp8x = [82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80, 86, 80, 56, 88, 10, 0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 127, 0, 0];
  expect(imageSize(new Uint8Array(vp8x))).toBe(256);
  expect(imageSize(new TextEncoder().encode('<svg viewBox="0 0 1 1"></svg>'), "image/svg+xml")).toBe(Infinity);
  expect(imageSize(new TextEncoder().encode("not an image"))).toBeNull();
});

test("icon: the biggest real file wins, whatever the page claims", async () => {
  const web = new FakeWeb({
    "https://x.com/": home('<link rel="icon" sizes="192x192" href="/claims-big.png"><link rel="icon" sizes="16x16" href="/real-big.png"><link rel="apple-touch-icon" href="/t.png">'),
    "https://x.com/claims-big.png": png(32),
    "https://x.com/real-big.png": png(512),
    "https://x.com/t.png": png(180),
  });
  expect(await findIcon("https://x.com/blog/feed.xml", web.client())).toBe("https://x.com/real-big.png");
});

test("icon: the web app manifest's icons count, resolved against the manifest", async () => {
  const manifest = JSON.stringify({ icons: [{ src: "icons/192.png", sizes: "192x192" }, { src: "icons/512.png", sizes: "512x512" }] });
  const web = new FakeWeb({
    "https://x.com/": home('<link rel="icon" href="/f.ico"><link rel="manifest" href="/app/site.webmanifest">'),
    "https://x.com/f.ico": ico([16, 32]),
    "https://x.com/app/site.webmanifest": { status: 200, body: manifest, headers: { "content-type": "application/manifest+json" } },
    "https://x.com/app/icons/192.png": png(192),
    "https://x.com/app/icons/512.png": png(512),
  });
  expect(await findIcon("https://x.com/", web.client())).toBe("https://x.com/app/icons/512.png");
});

test("icon: a declared icon that is missing or not an image is skipped", async () => {
  const web = new FakeWeb({
    "https://x.com/": home('<link rel="apple-touch-icon" href="/gone.png"><link rel="icon" href="/page.png">'),
    "https://x.com/page.png": { status: 200, body: "<html>", headers: { "content-type": "text/html" } },
    "https://x.com/favicon.ico": ico([16, 32, 48]),
  });
  expect(await findIcon("https://x.com/", web.client())).toBe("https://x.com/favicon.ico");
});

test("icon: a blocked homepage tries /apple-touch-icon.png and /favicon.ico, the bigger wins", async () => {
  const web = new FakeWeb({ "https://x.com/": { status: 403 }, "https://x.com/apple-touch-icon.png": png(180), "https://x.com/favicon.ico": ico([16, 32]) });
  expect(await findIcon("https://x.com/", web.client())).toBe("https://x.com/apple-touch-icon.png");
  const big = new FakeWeb({ "https://y.com/": { status: 403 }, "https://y.com/favicon.ico": ico([16, 256]) });
  expect(await findIcon("https://y.com/", big.client())).toBe("https://y.com/favicon.ico");
});

test("icon: an image of an unknown format still counts, after the measured ones", async () => {
  const odd: Route = { status: 200, body: "????", headers: { "content-type": "image/x-odd" } };
  expect(await findIcon("https://x.com/", new FakeWeb({ "https://x.com/": home('<link rel="icon" href="/odd">'), "https://x.com/odd": odd }).client()))
    .toBe("https://x.com/odd");
  const both = new FakeWeb({ "https://y.com/": home('<link rel="icon" href="/odd"><link rel="icon" href="/p.png">'), "https://y.com/odd": odd, "https://y.com/p.png": png(32) });
  expect(await findIcon("https://y.com/", both.client())).toBe("https://y.com/p.png");
});

test("icon: nothing found, or a failing site, is null and never throws", async () => {
  expect(await findIcon("https://z.com/", new FakeWeb({ "https://z.com/": home("") }).client())).toBeNull();
  expect(await findIcon("https://x.com/", new FakeWeb({ "https://x.com/": { status: 500 } }).client())).toBeNull();
  expect(await findIcon("not a url", new FakeWeb().client())).toBeNull();
});
