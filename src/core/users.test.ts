import { afterEach, beforeEach, expect, test } from "vitest";
import { testDb } from "./testdb";
import { addUser, listUsers, removeUser, userByToken } from "./users";

let t: Awaited<ReturnType<typeof testDb>>;
beforeEach(async () => (t = await testDb()));
afterEach(() => t.drop());

test("users: a token signs in its user; a new token replaces the old; removed users are gone", async () => {
  const owner = await addUser(t.db, "andrew", true);
  const reader = await addUser(t.db, "ann", false);
  expect(await userByToken(t.db, owner)).toEqual({ username: "andrew", owner: true });
  expect(await userByToken(t.db, reader)).toEqual({ username: "ann", owner: false });
  expect(await userByToken(t.db, "nope")).toBeNull();
  expect(await userByToken(t.db, "")).toBeNull();
  const again = await addUser(t.db, "ann", false);
  expect(await userByToken(t.db, reader)).toBeNull();
  expect(await userByToken(t.db, again)).toEqual({ username: "ann", owner: false });
  expect((await listUsers(t.db)).map((u) => [u.username, u.owner])).toEqual([["andrew", true], ["ann", false]]);
  expect(await removeUser(t.db, "ann")).toBe(true);
  expect(await removeUser(t.db, "ann")).toBe(false);
  expect(await userByToken(t.db, again)).toBeNull();
  await expect(addUser(t.db, "a b", false)).rejects.toThrow("invalid username");
});
