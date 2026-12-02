/**
 * The queries about accounts, the links that sign them in, and their sessions. With database.ts,
 * the only file with SQL about them. Every value goes in as a parameter; every row read is parsed.
 *
 * Times here are whole seconds since 1970, as the tables keep them. Tokens never reach this file:
 * only their hashes do.
 */
import { z } from "zod";
import { randomAvatar, type Avatar } from "../avatars.js";
import type { Database } from "./database.js";
import { one } from "./rows.js";

export interface Account {
  readonly id: string;
  /** Never shown to anyone but the account itself. */
  readonly email: string;
  /** What other people see. Null until the account picks one. */
  readonly displayName: string | null;
  /** What they wrote for their Profile: public, plain text, "" until they write one. */
  readonly description: string;
  /** Their Avatar's seven choices: public, wherever their name is. */
  readonly avatar: Avatar;
  readonly admin: boolean;
  readonly createdAt: number;
}

/** The seven columns an Avatar is kept in, as a row has them. */
const avatarColumns = {
  avatar_head: z.number().int(),
  avatar_eyes: z.number().int(),
  avatar_mouth: z.number().int(),
  avatar_brows: z.number().int(),
  avatar_nose: z.number().int(),
  avatar_face: z.number().int(),
  avatar_background: z.number().int(),
};

/** For another file's row that carries an account's Avatar (the Library's: db/games.ts). */
export const avatarRow = z.object(avatarColumns);

/** The same columns, for a SELECT that reads from `accounts`. */
export const AVATAR_COLUMNS = Object.keys(avatarColumns)
  .map((column) => `accounts.${column}`)
  .join(", ");

/** A row's seven columns as one Avatar. */
export function avatarOf(row: z.output<typeof avatarRow>): Avatar {
  return { head: row.avatar_head, eyes: row.avatar_eyes, mouth: row.avatar_mouth, brows: row.avatar_brows, nose: row.avatar_nose, face: row.avatar_face, background: row.avatar_background };
}

/** An Avatar's seven numbers, in the order of its columns. */
const avatarValues = (avatar: Avatar) => [avatar.head, avatar.eyes, avatar.mouth, avatar.brows, avatar.nose, avatar.face, avatar.background];

const accountRow = z
  .object({ id: z.string(), email: z.string(), display_name: z.string().nullable(), description: z.string(), admin: z.union([z.literal(0), z.literal(1)]), created_at: z.number().int(), ...avatarColumns })
  .transform((row): Account => ({ id: row.id, email: row.email, displayName: row.display_name, description: row.description, avatar: avatarOf(row), admin: row.admin === 1, createdAt: row.created_at }));

const ACCOUNT_COLUMNS = `accounts.id, accounts.email, accounts.display_name, accounts.description, accounts.admin, accounts.created_at, ${AVATAR_COLUMNS}`;

export function accountByEmail(db: Database, email: string): Account | undefined {
  return one(accountRow, db.prepare(`SELECT ${ACCOUNT_COLUMNS} FROM accounts WHERE email = ?`).get(email));
}

/** Makes an account. Its Avatar is random unless one is given, so no account is ever without one. */
export function createAccount(db: Database, account: { readonly id: string; readonly email: string; readonly createdAt: number; readonly avatar?: Avatar }): Account {
  const avatar = account.avatar ?? randomAvatar();
  db.prepare(
    "INSERT INTO accounts (id, email, created_at, avatar_head, avatar_eyes, avatar_mouth, avatar_brows, avatar_nose, avatar_face, avatar_background) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).run(account.id, account.email, account.createdAt, ...avatarValues(avatar));
  return { id: account.id, email: account.email, displayName: null, description: "", avatar, admin: false, createdAt: account.createdAt };
}

/**
 * Sets the display name, and `key`, the form of it that must be unique. "taken" if another account
 * has a name with the same key.
 */
export function setDisplayName(db: Database, accountId: string, name: string, key: string): "set" | "taken" {
  const taken = one(z.object({ id: z.string() }), db.prepare("SELECT id FROM accounts WHERE display_name_key = ? AND id <> ?").get(key, accountId));
  if (taken !== undefined) return "taken";
  db.prepare("UPDATE accounts SET display_name = ?, display_name_key = ? WHERE id = ?").run(name, key, accountId);
  return "set";
}

/** Sets the description on the account's Profile. */
export function setProfileDescription(db: Database, accountId: string, description: string): void {
  db.prepare("UPDATE accounts SET description = ? WHERE id = ?").run(description, accountId);
}

/** Sets the account's Avatar. The choices were checked before they came here (avatars.ts, avatarSchema). */
export function setAvatar(db: Database, accountId: string, avatar: Avatar): void {
  db.prepare("UPDATE accounts SET avatar_head = ?, avatar_eyes = ?, avatar_mouth = ?, avatar_brows = ?, avatar_nose = ?, avatar_face = ?, avatar_background = ? WHERE id = ?").run(...avatarValues(avatar), accountId);
}

/**
 * What an account shows everyone: its display name, its description and its Avatar. `id` is for the server's
 * own next query and is told to nobody. Its email is never read here.
 */
export interface PublicAccount {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly avatar: Avatar;
}

/**
 * The public part of the account whose display name has this key (the form of a name that is
 * unique: setDisplayName), or undefined. An account that hasn't picked a name has no key, so it
 * is never found.
 */
export function publicAccountByNameKey(db: Database, key: string): PublicAccount | undefined {
  const row = db.prepare(`SELECT id, display_name AS name, description, ${AVATAR_COLUMNS} FROM accounts WHERE display_name_key = ?`).get(key);
  return one(
    z.object({ id: z.string(), name: z.string(), description: z.string(), ...avatarColumns }).transform((found): PublicAccount => ({ id: found.id, name: found.name, description: found.description, avatar: avatarOf(found) })),
    row,
  );
}

export function createSignInLink(db: Database, link: { readonly tokenHash: string; readonly email: string; readonly createdAt: number; readonly expiresAt: number }): void {
  db.prepare("INSERT INTO sign_in_links (token_hash, email, created_at, expires_at) VALUES (?, ?, ?, ?)").run(link.tokenHash, link.email, link.createdAt, link.expiresAt);
}

export function deleteSignInLink(db: Database, tokenHash: string): void {
  db.prepare("DELETE FROM sign_in_links WHERE token_hash = ?").run(tokenHash);
}

/**
 * Uses a link up: marks it used if it is unused and in date, and returns its email. Undefined if
 * there is no such link, or it was used, or it ran out. One statement, so two presses at once can't
 * both use it.
 */
export function useSignInLink(db: Database, tokenHash: string, now: number): string | undefined {
  const row = db.prepare("UPDATE sign_in_links SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ? RETURNING email").get(now, tokenHash, now);
  return one(z.object({ email: z.string() }), row)?.email;
}

export function createSession(db: Database, session: { readonly tokenHash: string; readonly accountId: string; readonly createdAt: number; readonly expiresAt: number }): void {
  db.prepare("INSERT INTO sessions (token_hash, account_id, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?)").run(
    session.tokenHash,
    session.accountId,
    session.createdAt,
    session.createdAt,
    session.expiresAt,
  );
}

const sessionRow = z.object({ last_seen_at: z.number().int() });

/** The account a session belongs to, and when the session was last seen. Undefined if there is no such session, or it ran out. */
export function sessionAccount(db: Database, tokenHash: string, now: number): { readonly account: Account; readonly lastSeenAt: number } | undefined {
  const row = db.prepare(`SELECT ${ACCOUNT_COLUMNS}, sessions.last_seen_at FROM sessions JOIN accounts ON accounts.id = sessions.account_id WHERE sessions.token_hash = ? AND sessions.expires_at > ?`).get(tokenHash, now);
  if (row === undefined) return undefined;
  return { account: accountRow.parse(row), lastSeenAt: sessionRow.parse(row).last_seen_at };
}

/** Records a session's use, and moves the time it runs out to `expiresAt`. */
export function touchSession(db: Database, tokenHash: string, now: number, expiresAt: number): void {
  db.prepare("UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE token_hash = ?").run(now, expiresAt, tokenHash);
}

export function deleteSession(db: Database, tokenHash: string): void {
  db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
}

/** Deletes every link and session that has run out. A used link is kept until then: it is how a second press is told the link was used. */
export function deleteExpired(db: Database, now: number): void {
  db.prepare("DELETE FROM sign_in_links WHERE expires_at <= ?").run(now);
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now);
}
