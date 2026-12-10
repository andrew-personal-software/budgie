import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import type { Adapter } from "./base";
import { FakeWeb } from "./fakeweb";
import { createTicket, pendingTicket, probe, trackPending } from "./triage";

const URL_ = "https://odd.example.com/blog";
const YAML = `sources:
  # RSS / Atom
  - https://good.example.com/feed
  - https://odd.example.com/blog
  - url: https://pinned.example.com/eng
    adapter: listing
`;
const oddPage = () =>
  '<html><body><nav><a href="/about">About</a></nav><a href="/blog/2026/one">One</a><a href="/blog/2026/two">Two</a><a href="https://other.example.com/x">Elsewhere</a></body></html>';
const fake = (known: string[] = []): Adapter => ({
  name: "fake",
  discover: async (url) => (known.includes(url) ? { adapter: "fake", configKey: `fake:${url}`, config: { url }, title: "Fake Blog", siteDomain: "fake.example.com", previewTitles: ["One"] } : null),
  fetch: async () => ({ items: [], state: {} }),
});
const sparrow = (id = "BUDGIE-7") => {
  const calls: { cmd: string[]; input: string }[] = [];
  const run = async (cmd: string[], input: string) => {
    calls.push({ cmd, input });
    return JSON.stringify({ id, title: "t" });
  };
  return { calls, run };
};
const tmpYaml = (text: string) => {
  const path = join(mkdtempSync(join(tmpdir(), "budgie-")), "sources.yaml");
  writeFileSync(path, text);
  return path;
};

test("probe reports each adapter and the page's own links", async () => {
  const result = await probe(URL_, new FakeWeb({ [URL_]: oddPage() }).client(), [fake()]);
  expect(result.found).toBeNull();
  expect(result.report).toContain("- fake: nothing found");
  expect(result.report).toContain("HTTP 200");
  expect(result.report).toContain("/blog/2026/one");
  expect(result.report).toContain("/about");
  expect(result.report).not.toContain("other.example.com");
  expect((await probe(URL_, new FakeWeb().client(), [fake([URL_])])).found?.title).toBe("Fake Blog");
});

test("a ticket carries the report to the project, with an optional parent", async () => {
  const result = await probe(URL_, new FakeWeb({ [URL_]: oddPage() }).client(), [fake()]);
  const s = sparrow();
  expect(await createTicket(result, "BUDGIE", "sparrow", null, s.run)).toBe("BUDGIE-7");
  const { cmd, input } = s.calls[0];
  expect(cmd.slice(0, 3)).toEqual(["sparrow", "create", "--json"]);
  expect(cmd[cmd.indexOf("--project") + 1]).toBe("BUDGIE");
  expect(cmd).not.toContain("--parent");
  expect(cmd[cmd.indexOf("--title") + 1]).toBe("no feed found for odd.example.com/blog");
  expect(input.startsWith(result.report)).toBe(true);
  expect(input).toContain("include:");
  await createTicket(result, "BUDGIE", "sparrow", "BUDGIE-2", s.run);
  expect(s.calls[1].cmd[s.calls[1].cmd.indexOf("--parent") + 1]).toBe("BUDGIE-2");
});

test("pending: moves a plain entry, keeps comments, appends, and refuses when pending is not last", () => {
  const path = tmpYaml(YAML);
  trackPending(path, URL_, "BUDGIE-7");
  const text = readFileSync(path, "utf8");
  expect(text).toContain("# RSS / Atom");
  const data = parse(text);
  expect(data.sources).not.toContain(URL_);
  expect(data.pending).toEqual([{ url: URL_, ticket: "BUDGIE-7" }]);
  trackPending(path, "https://new.example.com/", "BUDGIE-8");
  expect(parse(readFileSync(path, "utf8")).pending[1]).toEqual({ url: "https://new.example.com/", ticket: "BUDGIE-8" });
  expect(pendingTicket(path, URL_)).toBe("BUDGIE-7");
  expect(pendingTicket(path, "https://good.example.com/feed")).toBeNull();
  const bad = tmpYaml("pending:\n  - url: https://a.example.com/\n    ticket: 1\nsources:\n  - https://b.example.com/\n");
  expect(() => trackPending(bad, URL_, "BUDGIE-7")).toThrow(/last section/);
});
