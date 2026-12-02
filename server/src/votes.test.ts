// Votes, through the routes a browser calls, over real HTTP, against a database in memory: who may
// Vote and for what, that a Vote is one per account and Game, and the order the Library's list
// comes in because of them.
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { createAccount, createSession, setDisplayName } from "./db/accounts.js";
import { IN_MEMORY, openDatabase, type Database } from "./db/database.js";
import { createGame, createVersion, finishCheck, publish, takeDown, unpublish } from "./db/games.js";
import { addPlay } from "./db/plays.js";
import { createServer, type RunningServer } from "./index.js";

const SITE = "https://boilergames.test";
const NOT_FOUND = { error: "There's no such Game in the Library." };

let root: string;
let database: Database;
let server: RunningServer;
let base: string;

/** An account with a display name and a session: `call(..., id)` is then that account's browser. */
function account(id: string): void {
  createAccount(database, { id, email: `${id}@purdue.edu`, createdAt: 1 });
  setDisplayName(database, id, id, id);
  createSession(database, { tokenHash: createHash("sha256").update(`token-${id}`).digest("hex"), accountId: id, createdAt: 1, expiresAt: 9e9 });
}

/** A Game of `ownerId`'s with one ready Version, published unless told otherwise. */
function game(id: string, ownerId: string, options: { publish?: boolean; madeAt?: number } = {}): void {
  createGame(database, { id, ownerId, createdAt: 1 });
  createVersion(database, { id: `${id}-v1`, gameId: id, source: "//", createdAt: options.madeAt ?? 100 });
  finishCheck(database, `${id}-v1`, { ok: true, bundle: "//", about: { title: id, players: { min: 2, max: 5 } } }, 2);
  if (options.publish !== false) publish(database, id, `${id}-v1`);
}

/** A request as a signed-in account's browser would send it from the site's own page (signed out: no id). */
async function call(method: "GET" | "PUT" | "DELETE", gameId: string, accountId?: string): Promise<{ status: number; body: unknown; cache: string | null }> {
  const headers: Record<string, string> = accountId === undefined ? {} : { cookie: `__Host-session=token-${accountId}` };
  const changing = method !== "GET";
  const response = await fetch(`${base}/api/library/${gameId}/vote`, {
    method,
    headers: changing ? { ...headers, origin: SITE, "content-type": "application/json" } : headers,
    ...(changing ? { body: "{}" } : {}),
  });
  return { status: response.status, body: await response.json(), cache: response.headers.get("cache-control") };
}

const entry = async (id: string) => (await (await fetch(`${base}/api/library/${id}`)).json()) as { votes: number };
const order = async () => ((await (await fetch(`${base}/api/library`)).json()) as { id: string }[]).map((each) => each.id);

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "votes-"));
  await mkdir(join(root, "client"));
  await mkdir(join(root, "games"));
  await writeFile(join(root, "client/index.html"), "<!doctype html><title>BoilerGames</title>");
  await writeFile(join(root, "games/games.json"), JSON.stringify([{ id: "demo", title: "Demo", players: { min: 1, max: 4 } }]));
  await writeFile(join(root, "games/demo.js"), "var BoilerGamesGame = {};");
});
afterAll(async () => {
  await rm(root, { recursive: true });
});

beforeEach(async () => {
  database = openDatabase({ file: IN_MEMORY, log: () => undefined });
  for (const id of ["ada", "bo", "cy"]) account(id);
  game("adas", "ada");
  server = createServer({ clientDist: join(root, "client"), gamesDist: join(root, "games"), siteOrigin: SITE, frameUrl: "https://play.test/v1/", database });
  await new Promise<void>((resolve) => server.http.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.http.address() as AddressInfo).port}`;
});
afterEach(async () => {
  await server.close();
  database.close();
});

test("a signed-in member gives a Game their Vote: the Game's Votes go up by one, and the member is told theirs is given", async () => {
  expect((await entry("adas")).votes).toBe(0);
  expect(await call("GET", "adas", "bo")).toEqual({ status: 200, body: { yours: "not-given" }, cache: "no-store" });

  expect(await call("PUT", "adas", "bo")).toEqual({ status: 200, body: { votes: 1, yours: "given" }, cache: "no-store" });
  expect((await entry("adas")).votes).toBe(1);
  expect((await call("GET", "adas", "bo")).body).toEqual({ yours: "given" });
  // Someone else's Vote is their own.
  expect((await call("GET", "adas", "cy")).body).toEqual({ yours: "not-given" });
  expect((await call("PUT", "adas", "cy")).body).toEqual({ votes: 2, yours: "given" });
});

test("a second Vote for the same Game changes nothing", async () => {
  await call("PUT", "adas", "bo");
  expect(await call("PUT", "adas", "bo")).toMatchObject({ status: 200, body: { votes: 1, yours: "given" } });
  expect((await entry("adas")).votes).toBe(1);
});

test("a Vote is taken back, and taking back one that was never given changes nothing", async () => {
  await call("PUT", "adas", "bo");
  await call("PUT", "adas", "cy");
  expect(await call("DELETE", "adas", "bo")).toEqual({ status: 200, body: { votes: 1, yours: "not-given" }, cache: "no-store" });
  expect((await call("DELETE", "adas", "bo")).body).toEqual({ votes: 1, yours: "not-given" });
  expect((await entry("adas")).votes).toBe(1);
  expect((await call("GET", "adas", "cy")).body).toEqual({ yours: "given" });
});

test("signed out, nobody can Vote or take one back, and is told they are signed out", async () => {
  expect(await call("GET", "adas")).toEqual({ status: 200, body: { yours: "signed-out" }, cache: "no-store" });
  for (const method of ["PUT", "DELETE"] as const) expect(await call(method, "adas")).toMatchObject({ status: 401, body: { error: "Sign in first." } });
  expect((await entry("adas")).votes).toBe(0);
});

test("a Creator can't Vote for their own Game", async () => {
  expect((await call("GET", "adas", "ada")).body).toEqual({ yours: "own" });
  expect(await call("PUT", "adas", "ada")).toMatchObject({ status: 403, body: { error: "This is your Game, so you can't Vote for it." } });
  expect((await entry("adas")).votes).toBe(0);
});

test("a Game that isn't in the Library can't be voted for: unpublished, taken down and never-existing are the same 'not found', to its owner too", async () => {
  game("private", "ada", { publish: false });
  game("down", "ada");
  takeDown(database, "down", 400);
  for (const id of ["private", "down", "adas-v1", "never-was"]) {
    for (const who of ["bo", "ada"]) {
      for (const method of ["GET", "PUT", "DELETE"] as const) expect(await call(method, id, who), `${method} ${id} as ${who}`).toMatchObject({ status: 404, body: NOT_FOUND });
    }
    expect(await call("GET", id), `GET ${id} signed out`).toMatchObject({ status: 404, body: NOT_FOUND });
  }
  expect(database.prepare("SELECT count(*) AS n FROM votes").get()).toEqual({ n: 0 });
});

test("a Vote given while a Game was published can't be seen while it is unpublished, and counts again when it is back", async () => {
  await call("PUT", "adas", "bo");
  unpublish(database, "adas");
  expect((await call("GET", "adas", "bo")).status).toBe(404);
  publish(database, "adas", "adas-v1");
  expect((await entry("adas")).votes).toBe(1);
});

test("an Official game takes Votes like any other Game", async () => {
  expect((await entry("demo")).votes).toBe(0);
  expect((await call("PUT", "demo", "bo")).body).toEqual({ votes: 1, yours: "given" });
  expect((await call("GET", "demo", "bo")).body).toEqual({ yours: "given" });
  expect((await entry("demo")).votes).toBe(1);
  expect((await call("DELETE", "demo", "bo")).body).toEqual({ votes: 0, yours: "not-given" });
});

test("a request to Vote from another site's page is refused", async () => {
  const response = await fetch(`${base}/api/library/adas/vote`, { method: "PUT", headers: { cookie: "__Host-session=token-bo", origin: "https://evil.test", "content-type": "application/json" }, body: "{}" });
  expect(response.status).toBe(403);
  expect((await entry("adas")).votes).toBe(0);
});

test("the Library's list comes sorted by most Votes, ties broken by most Counted plays and then by title, Official games ranked like any other", async () => {
  // Made oldest to newest: adas, quiet, played, loved, liked. "demo" is the Official game.
  game("quiet", "ada", { madeAt: 200 });
  game("played", "ada", { madeAt: 300 });
  game("loved", "ada", { madeAt: 400 });
  game("liked", "ada", { madeAt: 500 });
  // With no Vote and no play, by title (each Game's title here is its id; the Official game's is "Demo").
  expect(await order()).toEqual(["adas", "demo", "liked", "loved", "played", "quiet"]);

  await call("PUT", "loved", "bo");
  await call("PUT", "loved", "cy");
  await call("PUT", "liked", "bo");
  await call("PUT", "demo", "cy");
  addPlay(database, { gameId: "played" });
  addPlay(database, { gameId: "liked" });
  addPlay(database, { gameId: "liked" });
  addPlay(database, { official: "demo" });
  // loved has 2 Votes; liked and demo have 1 each, and liked has more plays; played has only a play.
  expect(await order()).toEqual(["loved", "liked", "demo", "played", "adas", "quiet"]);
});
