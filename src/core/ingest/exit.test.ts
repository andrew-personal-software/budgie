import { expect, test } from "vitest";
import { ingestExitCode } from "./pipeline";

const results = (...r: (number | string)[]) => new Map(r.map((v, i) => [i + 1, v]));

test("ingest exits 0 when one source of several fails", () => {
  expect(ingestExitCode(results(3, "Error: HTTP 503", 0))).toBe(0);
});

test("ingest exits 1 when every source fails", () => {
  expect(ingestExitCode(results("Error: HTTP 503", "TimeoutError: timed out"))).toBe(1);
});

test("ingest exits 0 with no active sources", () => {
  expect(ingestExitCode(results())).toBe(0);
});
