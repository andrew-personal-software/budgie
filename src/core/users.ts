import { hashToken, isUsername, newToken, type Viewer } from "./auth";
import type { Db } from "./db";

export type User = Viewer & { createdAt: Date };

/** Adds a user, or gives an existing one a new token. Returns the token: only its hash is kept. */
export async function addUser(db: Db, username: string, owner: boolean): Promise<string> {
  if (!isUsername(username)) throw new Error(`invalid username: ${username}`);
  const token = newToken();
  await db`INSERT INTO users (username, token_hash, owner) VALUES (${username}, ${hashToken(token)}, ${owner})
    ON CONFLICT (username) DO UPDATE SET token_hash = excluded.token_hash, owner = excluded.owner`;
  return token;
}

/** True when there was such a user. Their session cookie still works until it ends or SESSION_SECRET changes. */
export async function removeUser(db: Db, username: string): Promise<boolean> {
  return (await db`DELETE FROM users WHERE username = ${username}`).count > 0;
}

export async function listUsers(db: Db): Promise<User[]> {
  return db<User[]>`SELECT username, owner, created_at AS "createdAt" FROM users ORDER BY username`;
}

/** The user a sign-in token belongs to, or null. */
export async function userByToken(db: Db, token: string): Promise<Viewer | null> {
  if (!token) return null;
  const [u] = await db<Viewer[]>`SELECT username, owner FROM users WHERE token_hash = ${hashToken(token)}`;
  return u ?? null;
}
