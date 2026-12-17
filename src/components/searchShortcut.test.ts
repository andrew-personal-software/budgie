import { expect, test } from "vitest";
import { isSearchShortcut } from "./searchShortcut";

const key = (k: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean }> = {}, target: object | null = { tagName: "BODY" }) =>
  ({ key: k, ctrlKey: false, metaKey: false, altKey: false, ...mods, target }) as Parameters<typeof isSearchShortcut>[0];

test("/ focuses search unless you are typing or holding a modifier", () => {
  expect(isSearchShortcut(key("/"))).toBe(true);
  expect(isSearchShortcut(key("/", {}, { tagName: "A" }))).toBe(true);
  expect(isSearchShortcut(key("/", {}, null))).toBe(true);
  expect(isSearchShortcut(key("a"))).toBe(false);
  for (const tagName of ["INPUT", "TEXTAREA", "SELECT"]) expect(isSearchShortcut(key("/", {}, { tagName }))).toBe(false);
  expect(isSearchShortcut(key("/", {}, { tagName: "DIV", isContentEditable: true }))).toBe(false);
  for (const mod of ["ctrlKey", "metaKey", "altKey"] as const) expect(isSearchShortcut(key("/", { [mod]: true }))).toBe(false);
});
