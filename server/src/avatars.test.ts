// Avatars, over real HTTP: an account's Avatar is seven choices, checked on the way in, and shown
// wherever its Creator's name is (their Profile, the Library, a Game's page). Nothing is uploaded.
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { AVATAR_OPTIONS, randomAvatar, type Avatar } from "./avatars.js";
import { createAccount, createSession, setDisplayName } from "./db/accounts.js";
import { IN_MEMORY, openDatabase, type Database } from "./db/database.js";
import { createGame, createVersion, finishCheck, publish } from "./db/games.js";
import { createServer, type RunningServer } from "./index.js";

const SITE = "https://boilergames.test";
const ADAS: Avatar = { head: 2, eyes: 1, mouth: 0, brows: 3, nose: 1, face: 5, background: 2 };
const GRACES: Avatar = { head: 0, eyes: 0, mouth: 0, brows: 0, nose: 0, face: 0, background: 0 };
/** The last choice of every part: the top of each range. */
const LAST: Avatar = { head: 5, eyes: 5, mouth: 5, brows: 3, nose: 3, face: 7, background: 7 };
const PARTS = Object.keys(AVATAR_OPTIONS) as (keyof Avatar)[];

let root: string;
let database: Database;
let server: RunningServer;
let base: string;

function account(id: string, name: string, avatar: Avatar): string {
  createAccount(database, { id, email: `${id}@purdue.edu`, createdAt: 1, avatar });
  setDisplayName(database, id, name, name.toLowerCase());
  const token = `token-of-${id}`;
  createSession(database, { tokenHash: createHash("sha256").update(token).digest("hex"), accountId: id, createdAt: 1, expiresAt: 9e9 });
  return `__Host-session=${token}`;
}

function game(id: string, ownerId: string, title: string): void {
  createGame(database, { id, ownerId, createdAt: 1 });
  createVersion(database, { id: `${id}-v1`, gameId: id, source: "// the source", createdAt: 100 });
  finishCheck(database, `${id}-v1`, { ok: true, bundle: "// the bundle", about: { title, players: { min: 2, max: 5 } } }, 2);
  publish(database, id, `${id}-v1`);
}

async function call(method: string, path: string, options: { body?: unknown; cookie?: string } = {}): Promise<{ status: number; body: unknown }> {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { ...(method === "GET" ? {} : { origin: SITE, "content-type": "application/json" }), ...(options.cookie === undefined ? {} : { cookie: options.cookie }) },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  return { status: response.status, body: (await response.json()) as unknown };
}

const myAvatar = async (cookie: string) => ((await call("GET", "/api/me", { cookie })).body as { account: { avatar: Avatar } }).account.avatar;
const profileAvatar = async (name: string) => ((await call("GET", `/api/profiles/${name}`)).body as { avatar: Avatar }).avatar;
const creatorAvatar = async (gameId: string) => ((await call("GET", `/api/library/${gameId}`)).body as { creatorAvatar: unknown }).creatorAvatar;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "avatars-"));
  await mkdir(join(root, "client"));
  await mkdir(join(root, "games"));
  await writeFile(join(root, "client/index.html"), "<!doctype html><title>BoilerGames</title>");
  await writeFile(join(root, "games/games.json"), JSON.stringify([{ id: "official-one", title: "Official One", players: { min: 2, max: 8 }, description: "The site's own." }]));
  await writeFile(join(root, "games/official-one.js"), "// the bundle");
});
afterAll(async () => {
  await rm(root, { recursive: true });
});

let ada: string;
beforeEach(async () => {
  database = openDatabase({ file: IN_MEMORY, log: () => undefined });
  ada = account("a1", "Ada", ADAS);
  account("g1", "Grace", GRACES);
  game("adas", "a1", "Ada's Game");
  server = createServer({ clientDist: join(root, "client"), gamesDist: join(root, "games"), siteOrigin: SITE, frameUrl: "https://play.test/v1/", database });
  await new Promise<void>((resolve) => server.http.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.http.address() as AddressInfo).port}`;
});
afterEach(async () => {
  await server.close();
  database.close();
});

test("an Avatar has 6 heads, eyes and mouths, 4 brows and noses, and 8 face and background colours to choose from", () => {
  // The approved sheet (docs/SPEC.md, "The Library and its people"). The page's shapes are counted against the same numbers.
  expect(AVATAR_OPTIONS).toEqual({ head: 6, eyes: 6, mouth: 6, brows: 4, nose: 4, face: 8, background: 8 });
});

test("an account is told its own Avatar, and its Profile, its Games in the Library and its Game's page show it; an Official game has none", async () => {
  expect(await myAvatar(ada)).toEqual(ADAS);
  expect(await profileAvatar("Ada")).toEqual(ADAS);
  const profile = (await call("GET", "/api/profiles/Ada")).body as { games: { creatorAvatar: unknown }[] };
  expect(profile.games.map((entry) => entry.creatorAvatar)).toEqual([ADAS]);
  const library = (await call("GET", "/api/library")).body as { id: string; creatorAvatar: unknown }[];
  expect(Object.fromEntries(library.map((entry) => [entry.id, entry.creatorAvatar]))).toEqual({ adas: ADAS, "official-one": null });
  expect(await creatorAvatar("adas")).toEqual(ADAS);
  expect(await creatorAvatar("official-one")).toBeNull();
});

test("a signed-in account changes its own Avatar, to the first or the last choice of every part, and nobody else's changes", async () => {
  for (const chosen of [LAST, GRACES, { ...ADAS, mouth: 4 }]) {
    const reply = await call("POST", "/api/me/avatar", { body: { avatar: chosen }, cookie: ada });
    expect(reply.status).toBe(200);
    expect((reply.body as { account: unknown }).account).toMatchObject({ displayName: "Ada", avatar: chosen });
    expect(await myAvatar(ada)).toEqual(chosen);
    expect(await profileAvatar("Ada")).toEqual(chosen);
  }
  expect(await profileAvatar("Grace")).toEqual(GRACES);
  expect(await creatorAvatar("adas")).toEqual({ ...ADAS, mouth: 4 });
});

test("nobody signed in changes an Avatar", async () => {
  expect(await call("POST", "/api/me/avatar", { body: { avatar: LAST } })).toEqual({ status: 401, body: { error: "Sign in first." } });
  expect(await profileAvatar("Ada")).toEqual(ADAS);
});

test("choices are checked on the way in: one past a part's range, below zero, not a whole number, missing, or anything that isn't one of the seven is refused, and the Avatar stays as it was", async () => {
  const refused: unknown[] = [
    // One past the last choice of each part.
    { ...ADAS, head: 6 },
    { ...ADAS, eyes: 6 },
    { ...ADAS, mouth: 6 },
    { ...ADAS, brows: 4 },
    { ...ADAS, nose: 4 },
    { ...ADAS, face: 8 },
    { ...ADAS, background: 8 },
    { ...ADAS, head: -1 },
    { ...ADAS, eyes: 1.5 },
    { ...ADAS, mouth: "2" },
    { ...ADAS, brows: null },
    { ...ADAS, nose: 1e9 },
    { ...ADAS, face: true },
    // A part left out.
    { head: 2, eyes: 1, mouth: 0, brows: 3, nose: 1, face: 5 },
    // Something that isn't a choice at all: a picture, a colour of their own, markup.
    { ...ADAS, picture: "https://example.com/me.png" },
    { ...ADAS, background: "#ff0000" },
    { ...ADAS, hat: 1 },
    [2, 1, 0, 3, 1, 5, 2],
    "<svg onload=alert(1)>",
    null,
  ];
  for (const avatar of refused) {
    const reply = await call("POST", "/api/me/avatar", { body: { avatar }, cookie: ada });
    expect(reply, JSON.stringify(avatar)).toEqual({ status: 400, body: { error: "That isn't an Avatar the site can draw. Choose each part from the ones shown." } });
  }
  expect((await call("POST", "/api/me/avatar", { body: {}, cookie: ada })).status).toBe(400);
  expect(await myAvatar(ada)).toEqual(ADAS);
});

test("a random Avatar is always within every part's range, and they are not all the same", () => {
  const made = Array.from({ length: 400 }, () => randomAvatar());
  for (const avatar of made) {
    expect(Object.keys(avatar).sort()).toEqual([...PARTS].sort());
    for (const part of PARTS) {
      expect(Number.isInteger(avatar[part])).toBe(true);
      expect(avatar[part]).toBeGreaterThanOrEqual(0);
      expect(avatar[part]).toBeLessThan(AVATAR_OPTIONS[part]);
    }
  }
  // 400 of them reach every choice of every part: the chance that one is missed is far under one in a billion.
  for (const part of PARTS) expect(new Set(made.map((avatar) => avatar[part])).size, part).toBe(AVATAR_OPTIONS[part]);
});

test("an account made without choices gets a random Avatar, so none is blank", async () => {
  createAccount(database, { id: "n1", email: "n1@purdue.edu", createdAt: 1 });
  setDisplayName(database, "n1", "New", "new");
  const avatar = await profileAvatar("New");
  for (const part of PARTS) {
    expect(Number.isInteger(avatar[part])).toBe(true);
    expect(avatar[part]).toBeLessThan(AVATAR_OPTIONS[part]);
  }
});
