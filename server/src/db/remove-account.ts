/**
 * Removing an account: everything the database keeps about the account, in the order the tables'
 * keys allow, in one transaction, so it is all gone or none of it is. Two things run it, and both
 * through `removeAccountEverywhere`: the site's "Delete my account" button (sign-in.ts, DELETE
 * /api/me) and the owner's command (server/src/remove-account.ts; docs/OPERATIONS.md, "Removing an account by
 * hand").
 *
 * A table added later that holds something of an account must be added to `removeAccount` here,
 * with its bytes in this file's test and in delete-account.test.ts.
 *
 * The order:
 * 0. Its Generations' steps, then its Generations, with the ideas and Concepts and code the AI wrote:
 *    a Generation points at the Game and Version it made, so they go first.
 * 1. Its Games are unpublished: a Game points at its published Version, and that Version at its
 *    Game, so one of the two links has to go first.
 * 2. Its Games' Versions, with their code.
 * 3. Its Games' counts of plays (only numbers, but they name the Game), the Votes its Games were
 *    given, and the Votes it gave (which say what it liked).
 * 4. Its Games.
 * 5. Its sessions (which would go with the account anyway: their key says ON DELETE CASCADE).
 * 6. Its GenAI Studio key, encrypted (the same).
 * 7. Sign-in links sent to its email address.
 * 8. The account, and with it its Profile: the display name and the description are columns of its
 *    row, and the Profile's Games went at 4.
 *
 * Removed means overwritten. By default SQLite only marks a deleted row's space as free, so the code
 * and the address would stay readable in the file until something else happened to be written
 * there. So `secure_delete` is on, which makes SQLite overwrite what it deletes with zeros: every
 * connection the server opens has it on from the start (database.ts, openDatabase), and
 * `removeAccount` turns it on again for the connections that don't come from there (each copy, and
 * the owner's command). Afterwards `emptyLog` empties the write-ahead log, where the database's newest pages
 * (the deleted rows' old contents among them) wait before they are written into the file.
 *
 * `removeAccountEverywhere` does both on the database and on each copy the server made of it before
 * a migration (database.ts, KEPT_COPIES), which would otherwise keep the account. The nightly backups
 * still hold it until each is deleted, within 60 days (docs/OPERATIONS.md, "The database's backups").
 */
import { readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { IN_MEMORY, transaction, type Database } from "./database.js";
import { one } from "./rows.js";

/** How many rows went from each table. */
export interface Removed {
  readonly generationSteps: number;
  readonly generations: number;
  readonly games: number;
  readonly versions: number;
  readonly plays: number;
  /** The Votes it gave, and the Votes its Games were given. */
  readonly votes: number;
  readonly sessions: number;
  readonly genaiKeys: number;
  readonly signInLinks: number;
  readonly accounts: number;
}

/**
 * Removes the account with this email address, and everything of it. Undefined if there is no such
 * account. Works on an older copy of the database too (the copies made before each migration), whose
 * tables may not all exist yet: a table it doesn't have holds nothing to remove.
 */
export function removeAccount(db: Database, email: string): Removed | undefined {
  const address = email.trim().toLowerCase();
  // What is deleted is overwritten with zeros, not only marked as free. Already on for the server's
  // own connection (openDatabase); not for a copy's, or the owner's command's.
  db.exec("PRAGMA secure_delete = ON");
  const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => String(row["name"])));
  const run = (table: string, sql: string, ...values: string[]) => (tables.has(table) ? Number(db.prepare(sql).run(...values).changes) : 0);
  return transaction(db, () => {
    const account = one(z.object({ id: z.string() }), db.prepare("SELECT id FROM accounts WHERE email = ?").get(address));
    if (account === undefined) return undefined;
    const theirGames = "SELECT id FROM games WHERE owner_id = ?";
    const generationSteps = run("generation_steps", "DELETE FROM generation_steps WHERE generation_id IN (SELECT id FROM generations WHERE account_id = ?)", account.id);
    const generations = run("generations", "DELETE FROM generations WHERE account_id = ?", account.id);
    run("games", "UPDATE games SET published_version_id = NULL WHERE owner_id = ?", account.id);
    const versions = run("versions", `DELETE FROM versions WHERE game_id IN (${theirGames})`, account.id);
    const plays = run("plays", `DELETE FROM plays WHERE subject IN (${theirGames})`, account.id);
    const votes = run("votes", `DELETE FROM votes WHERE account_id = ? OR subject IN (${theirGames})`, account.id, account.id);
    const games = run("games", "DELETE FROM games WHERE owner_id = ?", account.id);
    const sessions = run("sessions", "DELETE FROM sessions WHERE account_id = ?", account.id);
    const genaiKeys = run("genai_keys", "DELETE FROM genai_keys WHERE account_id = ?", account.id);
    const signInLinks = run("sign_in_links", "DELETE FROM sign_in_links WHERE email = ?", address);
    const accounts = run("accounts", "DELETE FROM accounts WHERE id = ?", account.id);
    return { generationSteps, generations, games, versions, plays, votes, sessions, genaiKeys, signInLinks, accounts };
  });
}

/**
 * Writes everything in the write-ahead log into the file and empties the log (a truncating
 * checkpoint), so no older copy of a page is left in it. True if it did; false if the database was
 * too busy to let it finish within the connection's timeout. A file not in WAL mode (the copies made
 * before a migration) has no such log, and is done at once.
 */
export function emptyLog(db: Database): boolean {
  const result = one(z.object({ busy: z.number().int() }), db.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get());
  return result?.busy === 0;
}

/** What was done to one file: the database's own, or a copy made before a migration. */
export interface RemovedFrom {
  readonly file: string;
  /** What went, or undefined if the account isn't in this file. */
  readonly removed: Removed | undefined;
  /** False if the file was too busy for its write-ahead log to be emptied: what was deleted may still be readable there. */
  readonly logEmptied: boolean;
}

/**
 * Removes the account with this email address from the database `db` is open on, and from each copy
 * of it the server made before a migration (`<file>.backup-<seconds>-before-<name>`, beside it),
 * and empties each file's write-ahead log. The database's own file comes first in the answer.
 *
 * The log is emptied whether the account was found or not: a second run can finish what a busy one
 * couldn't. A database in memory has no file and no copies.
 */
export function removeAccountEverywhere(db: Database, email: string): RemovedFrom[] {
  const main = one(z.object({ file: z.string().nullable() }), db.prepare("SELECT file FROM pragma_database_list WHERE name = 'main'").get());
  const file = main?.file ?? "";
  const done: RemovedFrom[] = [{ file: file === "" ? IN_MEMORY : file, removed: removeAccount(db, email), logEmptied: emptyLog(db) }];
  if (file === "") return done;
  const prefix = `${basename(file)}.backup-`;
  const copies = readdirSync(dirname(file)).filter((name) => name.startsWith(prefix) && !/-(wal|shm|journal)$/.test(name)).sort();
  for (const name of copies) {
    const each = join(dirname(file), name);
    const copy = new DatabaseSync(each, { enableForeignKeyConstraints: true, timeout: 5_000 });
    try {
      done.push({ file: each, removed: removeAccount(copy, email), logEmptied: emptyLog(copy) });
    } finally {
      copy.close();
    }
  }
  return done;
}
