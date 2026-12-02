// The database: the real migration files, applied to a database in memory and to real files, as
// the server applies them at start.
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { IN_MEMORY, KEPT_COPIES, MIGRATIONS, openDatabase, transaction, type Database } from "./database.js";
import { countAsk, countStartedSince, generationById, moveGeneration } from "./generations.js";

const TABLES = ["accounts", "games", "genai_keys", "generation_steps", "generations", "migrations", "plays", "sessions", "sign_in_links", "versions", "votes"];
/** Every migration in server/migrations, in order. A test's own extra ones are numbered 0099 and up, after them all. */
const ALL_MIGRATIONS = ["0001-accounts.sql", "0002-games.sql", "0003-takedowns.sql", "0004-plays.sql", "0005-genai-keys.sql", "0006-generations.sql", "0007-busy-retries.sql", "0008-generations-counted.sql", "0009-votes.sql", "0010-profiles.sql", "0011-avatars.sql"];
const quiet = () => undefined;

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "db-"));
});
afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

/** The tables a database has, and whether each is STRICT. */
function tables(db: Database): Record<string, boolean> {
  const rows = db.prepare("SELECT name, strict FROM pragma_table_list WHERE schema = 'main' AND type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
  return Object.fromEntries(rows.map((row) => [String(row["name"]), row["strict"] === 1]));
}

function applied(db: Database): string[] {
  return db
    .prepare("SELECT name FROM migrations ORDER BY name")
    .all()
    .map((row) => String(row["name"]));
}

/** A folder holding the real migrations up to and including `last` (all of them unless given), and any `extra` files. */
function migrations(last?: string, extra: Record<string, string> = {}): string {
  const to = join(folder, `migrations-${Math.random().toString(36).slice(2)}`);
  cpSync(MIGRATIONS, to, { recursive: true, filter: (path) => last === undefined || !path.endsWith(".sql") || path.split("/").at(-1)! <= last });
  for (const [name, sql] of Object.entries(extra)) writeFileSync(join(to, name), sql);
  return to;
}

function copies(file: string): string[] {
  return readdirSync(folder)
    .filter((name) => name.startsWith(`${file.split("/").at(-1)!}.backup-`))
    .sort();
}

test("a new database gets every table, each STRICT, and records each migration", () => {
  const db = openDatabase({ file: IN_MEMORY, log: quiet });
  expect(tables(db)).toEqual(Object.fromEntries(TABLES.map((name) => [name, true])));
  expect(applied(db)).toEqual(ALL_MIGRATIONS);
  expect(db.prepare("PRAGMA foreign_keys").get()).toEqual(expect.objectContaining({ foreign_keys: 1 }));
  db.close();
});

test("a database file uses write-ahead logging, and opening it again changes nothing", () => {
  const file = join(folder, "site.db");
  const lines: string[] = [];
  openDatabase({ file, log: (line) => lines.push(line) }).close();
  expect(lines).toEqual(ALL_MIGRATIONS.map((name) => `Database: applied ${name}`));

  lines.length = 0;
  const again = openDatabase({ file, log: (line) => lines.push(line) });
  expect(lines).toEqual([]);
  expect(applied(again)).toEqual(ALL_MIGRATIONS);
  expect(again.prepare("PRAGMA journal_mode").get()).toEqual(expect.objectContaining({ journal_mode: "wal" }));
  again.close();
  expect(copies(file)).toEqual([]);
});

test("a database one migration behind gets only the missing one, and a copy of the file from before it", () => {
  const file = join(folder, "site.db");
  const old = openDatabase({ file, migrations: migrations("0001-accounts.sql"), log: quiet });
  old.prepare("INSERT INTO accounts (id, email, created_at) VALUES (?, ?, ?)").run("a1", "ada@purdue.edu", 1);
  old.close();

  const lines: string[] = [];
  const db = openDatabase({ file, now: () => 1_800_000_000_000, log: (line) => lines.push(line) });
  expect(lines.filter((line) => line.startsWith("Database: applied"))).toEqual(["Database: applied 0002-games.sql", "Database: applied 0003-takedowns.sql", "Database: applied 0004-plays.sql", "Database: applied 0005-genai-keys.sql", "Database: applied 0006-generations.sql", "Database: applied 0007-busy-retries.sql", "Database: applied 0008-generations-counted.sql", "Database: applied 0009-votes.sql", "Database: applied 0010-profiles.sql", "Database: applied 0011-avatars.sql"]);
  expect(Object.keys(tables(db))).toEqual(TABLES);
  expect(db.prepare("SELECT email FROM accounts").all()).toEqual([expect.objectContaining({ email: "ada@purdue.edu" })]);
  db.close();

  expect(copies(file)).toEqual(["site.db.backup-1800000000-before-0002-games"]);
  const copy = openDatabase({ file: join(folder, "site.db.backup-1800000000-before-0002-games"), migrations: migrations("0001-accounts.sql"), log: quiet });
  expect(Object.keys(tables(copy))).toEqual(["accounts", "migrations", "sessions", "sign_in_links"]);
  expect(copy.prepare("SELECT email FROM accounts").all()).toEqual([expect.objectContaining({ email: "ada@purdue.edu" })]);
  copy.close();
});

test(`only the last ${KEPT_COPIES} copies are kept`, () => {
  const file = join(folder, "site.db");
  openDatabase({ file, log: quiet }).close();
  const extra: Record<string, string> = {};
  for (let n = 3; n <= 7; n++) {
    extra[`009${n}-extra-${n}.sql`] = `CREATE TABLE extra_${n} (x INTEGER) STRICT;`;
    openDatabase({ file, migrations: migrations(undefined, extra), now: () => n * 1000, log: quiet }).close();
  }
  expect(copies(file)).toEqual(["site.db.backup-5-before-0095-extra-5", "site.db.backup-6-before-0096-extra-6", "site.db.backup-7-before-0097-extra-7"]);
});

test("a migration that fails leaves the database exactly as it was, and opening it throws", () => {
  const file = join(folder, "site.db");
  openDatabase({ file, log: quiet }).close();
  // It makes a table and changes a row, then fails part way.
  const broken = migrations(undefined, {
    "0099-broken.sql": "CREATE TABLE half_done (x INTEGER) STRICT;\nINSERT INTO accounts (id, email, created_at) VALUES ('b', 'b@purdue.edu', 2);\nTHIS IS NOT SQL;",
  });
  expect(() => openDatabase({ file, migrations: broken, log: quiet })).toThrow(/migration 0099-broken.sql failed, and the database is as it was before it/);

  const db = openDatabase({ file, log: quiet });
  expect(Object.keys(tables(db))).toEqual(TABLES);
  expect(applied(db)).toEqual(ALL_MIGRATIONS);
  expect(db.prepare("SELECT count(*) AS n FROM accounts").get()).toEqual(expect.objectContaining({ n: 0 }));
  db.close();
});

test("a migration that leaves a row pointing at nothing fails too", () => {
  const broken = migrations(undefined, { "0099-orphans.sql": "PRAGMA defer_foreign_keys = ON; INSERT INTO sessions VALUES ('h', 'nobody', 1, 1, 2);" });
  expect(() => openDatabase({ file: IN_MEMORY, migrations: broken, log: quiet })).toThrow(/0099-orphans.sql failed.*point at nothing/);
});

test("a migration changed after it was applied stops the database opening", () => {
  const file = join(folder, "site.db");
  openDatabase({ file, log: quiet }).close();
  const edited = migrations();
  writeFileSync(join(edited, "0002-games.sql"), "-- edited\n");
  expect(() => openDatabase({ file, migrations: edited, log: quiet })).toThrow(/0002-games.sql was changed after it was applied/);
});

test("a database with a migration this release doesn't know still opens, as after rolling a release back", () => {
  const file = join(folder, "site.db");
  openDatabase({ file, migrations: migrations(undefined, { "0099-newer.sql": "CREATE TABLE newer (x INTEGER) STRICT;" }), log: quiet }).close();
  const db = openDatabase({ file, log: quiet });
  expect(applied(db)).toEqual([...ALL_MIGRATIONS, "0099-newer.sql"]);
  db.close();
});

/**
 * The sha256 of every migration that has shipped: the file with each \r\n made \n, as openDatabase
 * reads it. 0001 to 0006 are what the live database recorded, read from it on 2026-11-20 (it applied
 * 0005 and 0006 from release 19ab53f). 0007 was pushed with 4630fcc, which never started there, but
 * a pushed file can start at any push after it, so it is held to the same rule. A new file's hash is
 * added here once it has been pushed (BUILD-PLAN, "Rules"), whether or not the release came up.
 */
const SHIPPED: Readonly<Record<string, string>> = {
  "0001-accounts.sql": "53250b38fe8c32f2620f5d6144672816a062e426a5ab2a263bfb5e613465a543",
  "0002-games.sql": "84f05d215eb5d280233dbb4fa89d0b478cd65d8c1418110dbf2a938cebb65ec5",
  "0003-takedowns.sql": "88ca4585d4ccadfe3f7e1e0c38b7ab2b4cda970423aee81917fea64251e8e098",
  "0004-plays.sql": "9d59bd2f161d9334ca56b9395a486d1d5f83aa86ff02bce4bea983cd4d44fb89",
  "0005-genai-keys.sql": "4348ca265f9a24b15a1afdf0517ecb7c4f2167309f2bea9f7331ce3baefb27a0",
  "0006-generations.sql": "d44a0d757ee64949553be78738e47e47df5d8a9ab973e9553a4029761e726cc4",
  "0007-busy-retries.sql": "cd056c9a7fbbb3769de7178d64774d2c8d2c298b3d25ed0cdfc40904c43d66cc",
  "0008-generations-counted.sql": "16c595889a08dc1362fe7daf0683136cc9c40fae825f2f136b373d3554db62a3",
};

test("a shipped migration is never edited: each file the live database has applied is byte for byte what shipped", () => {
  // Every test builds a fresh database, so none would see an edit; the live one would refuse to start.
  const now = Object.fromEntries(
    Object.keys(SHIPPED).map((name) => [name, createHash("sha256").update(readFileSync(join(MIGRATIONS, name), "utf8").replaceAll("\r\n", "\n")).digest("hex")]),
  );
  expect(now).toEqual(SHIPPED);
});

test("a database made by the release with 0001 to 0006, holding a Generation, opens with every migration, and its Generation is counted and carried on without the two columns no longer used", () => {
  // The live database's state: 0006 as release 19ab53f had it. 0007 and 0008 add busy_retries and
  // counted, which nothing reads or writes any more (ADR 0008's amendment): they stay at their defaults.
  const file = join(folder, "site.db");
  const old = openDatabase({ file, migrations: migrations("0006-generations.sql"), log: quiet });
  old.prepare("INSERT INTO accounts (id, email, created_at) VALUES (?, ?, ?)").run("a1", "ada@purdue.edu", 1);
  old.prepare("INSERT INTO generations (id, account_id, kind, idea, state, model_calls, created_at, updated_at) VALUES (?, ?, 'generation', 'taps', 'concept', 1, 1, 1)").run("g1", "a1");
  old.close();

  const lines: string[] = [];
  const db = openDatabase({ file, log: (line) => lines.push(line) });
  expect(lines.filter((line) => line.startsWith("Database: applied"))).toEqual(["Database: applied 0007-busy-retries.sql", "Database: applied 0008-generations-counted.sql", "Database: applied 0009-votes.sql", "Database: applied 0010-profiles.sql", "Database: applied 0011-avatars.sql"]);
  expect(applied(db)).toEqual(ALL_MIGRATIONS);
  // What the old release counted as a model call is an ask now, in the same column.
  expect(generationById(db, "g1")).toMatchObject({ state: "concept", asks: 1 });
  expect(countAsk(db, "g1", 16, 2)).toBe(2);
  expect(moveGeneration(db, "g1", ["concept"], "failed", { reason: "GenAI Studio was busy or down for too long." }, 3)).toBe(true);
  // A failed one counts toward its account's day, as every one started does.
  expect(countStartedSince(db, "a1", "generation", 0)).toBe(1);
  expect(db.prepare("SELECT busy_retries, counted FROM generations WHERE id = 'g1'").get()).toEqual({ busy_retries: 0, counted: 1 });
  db.close();
});

test("a Generation an earlier release left uncounted counts toward its account's day now", () => {
  const db = openDatabase({ file: join(folder, "site.db"), log: quiet });
  db.prepare("INSERT INTO accounts (id, email, created_at) VALUES (?, ?, ?)").run("a1", "ada@purdue.edu", 1);
  db.prepare("INSERT INTO generations (id, account_id, kind, idea, state, reason, counted, created_at, updated_at) VALUES (?, ?, 'generation', 'taps', 'failed', 'GenAI Studio was busy.', 0, 5, 5)").run("g1", "a1");
  expect(countStartedSince(db, "a1", "generation", 0)).toBe(1);
  expect(generationById(db, "g1")).toMatchObject({ state: "failed", asks: 0 });
  db.close();
});

test("a migration's line endings don't count as a change", () => {
  const file = join(folder, "site.db");
  openDatabase({ file, log: quiet }).close();
  const crlf = migrations();
  writeFileSync(join(crlf, "0002-games.sql"), readFileSync(join(MIGRATIONS, "0002-games.sql"), "utf8").replaceAll("\n", "\r\n"));
  openDatabase({ file, migrations: crlf, log: quiet }).close();
});

test("a file in the migrations folder that isn't named like one is refused", () => {
  expect(() => openDatabase({ file: IN_MEMORY, migrations: migrations(undefined, { "3-oops.sql": "" }), log: quiet })).toThrow(/four digits, a dash and a name/);
});

test("the tables refuse what the data rules forbid", () => {
  const db = openDatabase({ file: IN_MEMORY, log: quiet });
  const account = db.prepare("INSERT INTO accounts (id, email, created_at) VALUES (?, ?, ?)");
  account.run("a1", "ada@purdue.edu", 1);
  // STRICT: a time must be a whole number.
  expect(() => account.run("a2", "bo@purdue.edu", "yesterday")).toThrow();
  // One account per address, in lower case only.
  expect(() => account.run("a3", "ada@purdue.edu", 1)).toThrow(/UNIQUE/);
  expect(() => account.run("a4", "Cy@purdue.edu", 1)).toThrow(/CHECK/);
  // A session belongs to an account that exists.
  expect(() => db.prepare("INSERT INTO sessions VALUES ('h', 'nobody', 1, 1, 2)").run()).toThrow(/FOREIGN KEY/);

  db.prepare("INSERT INTO games (id, owner_id, created_at) VALUES ('g1', 'a1', 1), ('g2', 'a1', 1)").run();
  const version = db.prepare("INSERT INTO versions (id, game_id, number, made_by, source, state, sdk_version, created_at) VALUES (?, ?, ?, 'upload', 'code', 'checking', 'v1', 1)");
  version.run("v1", "g1", 1);
  version.run("v2", "g2", 1);
  // A ready Version has a bundle and an `about`; a failed one has its problems.
  expect(() => db.prepare("UPDATE versions SET state = 'ready', checked_at = 2 WHERE id = 'v1'").run()).toThrow(/CHECK/);
  db.prepare(`UPDATE versions SET state = 'ready', checked_at = 2, bundle = 'var x;', about = '{"title":"T"}' WHERE id = 'v1'`).run();
  // ...and once decided, never changes.
  expect(() => db.prepare(`UPDATE versions SET state = 'failed', problems = '[]' WHERE id = 'v1'`).run()).toThrow(/never changes state/);
  // A Game publishes only one of its own Versions.
  expect(() => db.prepare("UPDATE games SET published_version_id = 'v2' WHERE id = 'g1'").run()).toThrow(/FOREIGN KEY/);
  db.prepare("UPDATE games SET published_version_id = 'v1' WHERE id = 'g1'").run();
  db.close();
});

test("a transaction keeps all of its writes or none", () => {
  const db = openDatabase({ file: IN_MEMORY, log: quiet });
  const account = db.prepare("INSERT INTO accounts (id, email, created_at) VALUES (?, ?, 1)");
  expect(() =>
    transaction(db, () => {
      account.run("a1", "ada@purdue.edu");
      account.run("a2", "ada@purdue.edu");
    }),
  ).toThrow(/UNIQUE/);
  expect(db.prepare("SELECT count(*) AS n FROM accounts").get()).toEqual(expect.objectContaining({ n: 0 }));
  transaction(db, () => account.run("a1", "ada@purdue.edu"));
  expect(db.prepare("SELECT count(*) AS n FROM accounts").get()).toEqual(expect.objectContaining({ n: 1 }));
  db.close();
});

test("accounts made before Avatars get one when the migration runs: each choice within its range, not all the same, and the database refuses a choice outside its range", () => {
  const file = join(folder, "site.db");
  const old = openDatabase({ file, migrations: migrations("0010-profiles.sql"), log: quiet });
  for (let n = 0; n < 200; n++) old.prepare("INSERT INTO accounts (id, email, created_at) VALUES (?, ?, ?)").run(`a${n}`, `a${n}@purdue.edu`, 1);
  old.close();

  const db = openDatabase({ file, log: quiet });
  // How many choices each part has (docs/SPEC.md: 6 heads, eyes and mouths, 4 brows and noses, 8 of each colour).
  const options = { avatar_head: 6, avatar_eyes: 6, avatar_mouth: 6, avatar_brows: 4, avatar_nose: 4, avatar_face: 8, avatar_background: 8 };
  const rows = db.prepare(`SELECT ${Object.keys(options).join(", ")} FROM accounts`).all();
  expect(rows).toHaveLength(200);
  for (const [column, count] of Object.entries(options)) {
    const values = rows.map((row) => Number(row[column]));
    for (const value of values) {
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(count);
    }
    // Random per account and per part: 200 accounts reach every choice (the chance one is missed is under one in a billion).
    expect(new Set(values).size, column).toBe(count);
    expect(() => db.prepare(`UPDATE accounts SET ${column} = ? WHERE id = 'a0'`).run(count), column).toThrow(/CHECK/);
    expect(() => db.prepare(`UPDATE accounts SET ${column} = -1 WHERE id = 'a0'`).run(), column).toThrow(/CHECK/);
  }
  db.close();
});
