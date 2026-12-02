// "Delete my account", through the whole server over real HTTP, on a database in a file as the
// live one is: the same proof the owner's command has (db/remove-account.test.ts), that the
// account's bytes are gone from the file, its write-ahead log and each copy made before a migration.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createGame, createVersion, finishCheck, publish } from "./db/games.js";
import { saveKey } from "./db/genai-keys.js";
import { createGeneration } from "./db/generations.js";
import { emptyLog } from "./db/remove-account.js";
import { giveVote } from "./db/votes.js";
import { createServer, openDatabase, RecordedMail, type Database, type RunningServer } from "./index.js";

const SITE = "https://boilergames.test";
/** Ada's address, and text only her account holds: in a Version's code, her encrypted key, a Generation's idea, her Profile's description and what a Vote of hers is for. */
const ADA = "ada.secret.7f3a9c@purdue.edu";
const BO = "bo.stays.51c2@purdue.edu";
const CODE = "ada-secret-code-7f3a9c";
const SEALED = "ada-sealed-key-bytes-4e2b1d";
const IDEA = "ada-generation-text-9d1c5e";
/** Stands for the id of a Game she voted for, which says what she liked. */
const VOTED = "ada-voted-for-3c8e1f";
const ABOUT = "ada-profile-description-3b8e6f";
/** Everything of Ada's that must leave the file. */
const HERS = [ADA, CODE, SEALED, IDEA, VOTED, ABOUT];

let folder: string;
let file: string;
let copy: string;
let db: Database;
let mail: RecordedMail;
let server: RunningServer;
let base: string;
let logged: string[];

interface Reply {
  readonly status: number;
  readonly body: Record<string, unknown>;
  readonly cookies: string[];
}

/** A request as one of the site's pages makes it, unless `headers` says otherwise. */
async function call(method: string, path: string, options: { body?: unknown; cookie?: string; headers?: Record<string, string> } = {}): Promise<Reply> {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(method === "GET" ? {} : { origin: SITE, "content-type": "application/json" }),
      ...(options.cookie === undefined ? {} : { cookie: options.cookie }),
      ...options.headers,
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  let body: Record<string, unknown> = {};
  try {
    body = (await response.json()) as Record<string, unknown>;
  } catch {
    // Not JSON.
  }
  return { status: response.status, body, cookies: response.headers.getSetCookie() };
}

/** Signs in with the emailed link and picks a display name. The session cookie, as "name=value", and the account's id. */
async function signIn(email: string, name: string): Promise<{ cookie: string; id: string }> {
  expect((await call("POST", "/api/sign-in", { body: { email } })).status).toBe(200);
  const token = new URL(/https:\S+/.exec(mail.sent.at(-1)?.text ?? "")?.[0] ?? "").hash.slice(1);
  const reply = await call("POST", "/api/sign-in/confirm", { body: { token } });
  const cookie = reply.cookies[0]?.split(";")[0] ?? "";
  expect((await call("POST", "/api/me/display-name", { body: { displayName: name }, cookie })).status).toBe(200);
  return { cookie, id: (reply.body["account"] as { id: string }).id };
}

/** A published Game of `ownerId`'s, with `code` in its one Version. */
function publishedGame(id: string, ownerId: string, code: string): void {
  createGame(db, { id, ownerId, createdAt: 1 });
  createVersion(db, { id: `${id}-v1`, gameId: id, source: `// ${code}\n${"x".repeat(20_000)}`, createdAt: 1 });
  finishCheck(db, `${id}-v1`, { ok: true, bundle: `// built ${code}`, about: { title: `Game ${id}`, players: { min: 1, max: 4 } } }, 1);
  publish(db, id, `${id}-v1`);
}

/** Whether `text` is anywhere in `each` file or its write-ahead log, byte for byte. */
function onDisk(each: string, text: string): boolean {
  return [each, `${each}-wal`, `${each}-journal`].some((part) => existsSync(part) && readFileSync(part).includes(Buffer.from(text)));
}

/** Ada and Bo, signed in, each with a published Game and a Vote for the other's; Ada with a key, a Generation, a description on her Profile and one more Vote too. All of it in the file, and in a copy made before a migration. */
async function adaAndBo(): Promise<{ ada: { cookie: string; id: string }; bo: { cookie: string; id: string } }> {
  const ada = await signIn(ADA, "Ada L");
  const bo = await signIn(BO, "Bo B");
  publishedGame("adas-game", ada.id, CODE);
  publishedGame("bos-game", bo.id, "bo-code");
  saveKey(db, ada.id, { sealed: { ciphertext: Buffer.from(SEALED), nonce: Buffer.alloc(12, 3), tag: Buffer.alloc(16, 4) }, last4: "Kq7%", savedAt: 1 });
  createGeneration(db, { id: "adas-generation", accountId: ada.id, kind: "generation", idea: `An idea: ${IDEA}`, state: "concept", at: 1 });
  expect((await call("POST", "/api/me/description", { body: { description: `I make Games. ${ABOUT}` }, cookie: ada.cookie })).status).toBe(200);
  giveVote(db, ada.id, { official: VOTED });
  giveVote(db, ada.id, { gameId: "bos-game" });
  giveVote(db, bo.id, { gameId: "adas-game" });
  giveVote(db, bo.id, { official: "bo-voted-for" });
  // Into the file, as a long-running server's rows would be, and a copy as the server makes before a migration.
  expect(emptyLog(db)).toBe(true);
  db.prepare("VACUUM INTO ?").run(copy);
  for (const text of HERS) {
    expect(onDisk(file, text), text).toBe(true);
    expect(onDisk(copy, text), text).toBe(true);
  }
  return { ada, bo };
}

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), "delete-account-"));
  mkdirSync(join(folder, "client"));
  mkdirSync(join(folder, "games"));
  writeFileSync(join(folder, "client/index.html"), "<!doctype html><title>BoilerGames</title>");
  writeFileSync(join(folder, "games/games.json"), "[]");
  file = join(folder, "site.db");
  copy = `${file}.backup-1800000000-before-0004-plays`;
  db = openDatabase({ file, log: () => undefined });
  mail = new RecordedMail();
  logged = [];
  for (const method of ["log", "warn", "error", "info"] as const) vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void logged.push(args.map(String).join(" ")));
  server = createServer({
    clientDist: join(folder, "client"),
    gamesDist: join(folder, "games"),
    siteOrigin: SITE,
    frameUrl: "https://play.boilergames.test/v1/",
    mail,
    database: db,
    addressOf: () => "visitor-1",
  });
  await new Promise<void>((resolve) => server.http.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.http.address() as AddressInfo).port}`;
});
afterEach(async () => {
  await server.close();
  db.close();
  vi.restoreAllMocks();
  rmSync(folder, { recursive: true, force: true });
});

test("deleting my account leaves none of its bytes in the file, its write-ahead log or a copy made before a migration, and signs the browser out", async () => {
  const { ada, bo } = await adaAndBo();

  const reply = await call("DELETE", "/api/me", { body: { email: ADA }, cookie: ada.cookie });
  expect(reply.status, JSON.stringify(reply.body)).toBe(200);
  expect(reply.body).toEqual({ deleted: true });
  // Her Votes and the Vote her Game was given are gone; Bo's Vote for another Game stays.
  expect(db.prepare("SELECT account_id, subject FROM votes").all()).toEqual([{ account_id: bo.id, subject: "official:bo-voted-for" }]);

  // At once, with the site still running: nothing waits for a restart.
  for (const text of HERS) {
    expect(onDisk(file, text), `${text} in the file`).toBe(false);
    expect(onDisk(copy, text), `${text} in the copy`).toBe(false);
  }
  expect(onDisk(file, BO)).toBe(true);
  expect(onDisk(copy, BO)).toBe(true);

  // Signed out: the cookie is cleared, and the old one is nobody's.
  expect(reply.cookies[0]).toMatch(/^__Host-session=; .*Expires=Thu, 01 Jan 1970/);
  expect((await call("GET", "/api/me", { cookie: ada.cookie })).body["account"]).toBeNull();
  // Nothing about it in the server's log.
  expect(logged.join("\n")).not.toContain(ADA);
});

test("its Games go too, and leave the Library at once; nobody else's do", async () => {
  const { ada, bo } = await adaAndBo();
  expect((await call("GET", "/api/library/adas-game")).status).toBe(200);
  expect((await call("GET", "/api/profiles/Ada%20L")).body).toMatchObject({ name: "Ada L", description: `I make Games. ${ABOUT}` });

  expect((await call("DELETE", "/api/me", { body: { email: ADA }, cookie: ada.cookie })).status).toBe(200);

  expect((await call("GET", "/api/library/adas-game")).status).toBe(404);
  expect((await call("GET", "/api/games/adas-game/bundle.js")).status).toBe(404);
  // Its Profile goes with it; nobody else's does.
  expect((await call("GET", "/api/profiles/Ada%20L")).status).toBe(404);
  expect((await call("GET", "/api/profiles/Bo%20B")).body).toMatchObject({ name: "Bo B", description: "" });
  expect((await call("GET", "/api/library/bos-game")).status).toBe(200);
  expect(((await call("GET", "/api/me", { cookie: bo.cookie })).body["account"] as { email: string }).email).toBe(BO);
  // The address is free again: signing in with it makes a new, empty account.
  const again = await signIn(ADA, "Ada again");
  expect(again.id).not.toBe(ada.id);
  expect((await call("GET", "/api/my/games", { cookie: again.cookie })).body["games"]).toEqual([]);
});

test("the address typed to confirm must be the account's own, however it is typed", async () => {
  const { ada } = await adaAndBo();
  for (const body of [{}, { email: "" }, { email: BO }, { email: 7 }]) {
    const refused = await call("DELETE", "/api/me", { body, cookie: ada.cookie });
    expect(refused.status, JSON.stringify(body)).toBe(400);
    expect(refused.body["error"]).toBe("Type your own email address to delete your account.");
  }
  expect(((await call("GET", "/api/me", { cookie: ada.cookie })).body["account"] as { email: string }).email).toBe(ADA);
  expect((await call("DELETE", "/api/me", { body: { email: `  ${ADA.toUpperCase()} ` }, cookie: ada.cookie })).status).toBe(200);
});

test("only the signed-in account deletes itself: nobody signed in is refused, and naming someone else's address deletes nothing", async () => {
  const { ada, bo } = await adaAndBo();
  const nobody = await call("DELETE", "/api/me", { body: { email: ADA } });
  expect(nobody.status).toBe(401);
  // Bo, signed in, typing Ada's address: neither account goes.
  expect((await call("DELETE", "/api/me", { body: { email: ADA }, cookie: bo.cookie })).status).toBe(400);
  expect((await call("GET", "/api/me", { cookie: ada.cookie })).body["account"]).not.toBeNull();
  expect((await call("GET", "/api/me", { cookie: bo.cookie })).body["account"]).not.toBeNull();
  expect((await call("GET", "/api/library/adas-game")).status).toBe(200);
});

test("a request from another site is refused, as other changes are", async () => {
  const { ada } = await adaAndBo();
  const other = await call("DELETE", "/api/me", { body: { email: ADA }, cookie: ada.cookie, headers: { origin: "https://evil.example" } });
  expect(other.status).toBe(403);
  const form = await call("DELETE", "/api/me", { cookie: ada.cookie, headers: { "content-type": "application/x-www-form-urlencoded" } });
  expect(form.status).toBe(415);
  expect((await call("GET", "/api/me", { cookie: ada.cookie })).body["account"]).not.toBeNull();
  expect(onDisk(file, CODE) || onDisk(file, ADA)).toBe(true);
});
