// Starting the whole server from its settings, as main.ts does with process.env.
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { start } from "./start.js";

const ports = { PORT: "0", FRAME_PORT: "0", HOST: "127.0.0.1" };

test("in production without DATABASE_FILE, the server refuses to start and listens on nothing", async () => {
  await expect(start({ ...ports, NODE_ENV: "production" })).rejects.toThrow(/DATABASE_FILE must be set in production/);
});

test("in production without MAIL=ses, or with a MAIL it doesn't know, the server refuses to start", async () => {
  await expect(start({ ...ports, NODE_ENV: "production", DATABASE_FILE: "/nowhere/site.db" })).rejects.toThrow(/MAIL=ses must be set in production/);
  await expect(start({ ...ports, MAIL: "carrier-pigeon" })).rejects.toThrow(/MAIL must be "ses" or unset/);
});

test("in production with the fake model, or a model address that isn't https, the server refuses to start", async () => {
  const production = { ...ports, NODE_ENV: "production", DATABASE_FILE: "/nowhere/site.db", MAIL: "ses" };
  await expect(start({ ...production, GENAI_BASE_URL: "fake" })).rejects.toThrow(/GENAI_BASE_URL=fake is for development/);
  await expect(start({ ...production, GENAI_BASE_URL: "http://genai.example/api", GENAI_MODEL: "m" })).rejects.toThrow(/must be an https address in production/);
});

test("with DATABASE_FILE, the server makes the database there, brings it up to date and answers", async () => {
  const folder = mkdtempSync(join(tmpdir(), "start-"));
  const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  try {
    const file = join(folder, "site.db");
    const server = await start({ ...ports, NODE_ENV: "production", MAIL: "ses", DATABASE_FILE: file });
    try {
      expect(existsSync(file)).toBe(true);
      expect(log).toHaveBeenCalledWith("Database: applied 0001-baseline.sql");
      expect((await fetch(`http://127.0.0.1:${server.port}/api/config`)).status).toBe(200);
    } finally {
      await server.close();
    }
  } finally {
    log.mockRestore();
    warn.mockRestore();
    rmSync(folder, { recursive: true, force: true });
  }
});

test("with a database made before the baseline, the server refuses to start, says why, and leaves the file and its folder as they were", async () => {
  // As the live database was when the eleven files before 0001-baseline.sql were replaced: it
  // recorded their names, and has its tables already.
  const folder = mkdtempSync(join(tmpdir(), "start-"));
  try {
    const file = join(folder, "site.db");
    const old = new DatabaseSync(file);
    old.exec("CREATE TABLE migrations (name TEXT NOT NULL PRIMARY KEY, sha256 TEXT NOT NULL, applied_at INTEGER NOT NULL) STRICT");
    old.exec("INSERT INTO migrations VALUES ('0001-accounts.sql', 'a', 1), ('0011-avatars.sql', 'b', 1)");
    old.exec("CREATE TABLE accounts (id TEXT NOT NULL PRIMARY KEY, email TEXT NOT NULL) STRICT");
    old.exec("INSERT INTO accounts VALUES ('a1', 'ada@purdue.edu')");
    old.close();

    await expect(start({ ...ports, NODE_ENV: "production", MAIL: "ses", DATABASE_FILE: file })).rejects.toThrow(
      /made by migrations this release doesn't have \(0001-accounts\.sql, 0011-avatars\.sql\) and has never had 0001-baseline\.sql.*Starting again from an empty database/,
    );
    // No copy from before a migration, and nothing else new beside it.
    expect(readdirSync(folder).filter((name) => !/-(wal|shm)$/.test(name))).toEqual(["site.db"]);
    const after = new DatabaseSync(file);
    expect(after.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name").all().map((row) => row["name"])).toEqual(["accounts", "migrations"]);
    expect(after.prepare("SELECT email FROM accounts").all().map((row) => row["email"])).toEqual(["ada@purdue.edu"]);
    after.close();
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
