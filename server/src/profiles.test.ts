// Profiles, over real HTTP, against a database the test fills in directly: what a Profile shows and
// never shows (an email), which Games it lists, who may write its description and what the
// description may say, and that it goes with its account.
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { createAccount, createSession, setDisplayName } from "./db/accounts.js";
import { IN_MEMORY, openDatabase, type Database } from "./db/database.js";
import { createGame, createVersion, finishCheck, publish, setDescription, takeDown } from "./db/games.js";
import { addPlay } from "./db/plays.js";
import { removeAccount } from "./db/remove-account.js";
import { createServer, type RunningServer } from "./index.js";
import { PROFILE_DESCRIPTION_MAX } from "./profiles.js";

const SITE = "https://boilergames.test";
const ADA_EMAIL = "ada.private@purdue.edu";
/** Every account here has this Avatar (avatars.test.ts is about Avatars). */
const AVATAR = { head: 2, eyes: 1, mouth: 0, brows: 3, nose: 1, face: 5, background: 2 };
const NOT_FOUND = { status: 404, body: { error: "There's no such Profile." } };

let root: string;
let database: Database;
let server: RunningServer;
let base: string;

/** A Game of `ownerId` with one ready Version, published unless told otherwise. */
function game(id: string, ownerId: string, title: string, options: { publish?: boolean; madeAt?: number; description?: string } = {}): void {
  createGame(database, { id, ownerId, createdAt: 1 });
  createVersion(database, { id: `${id}-v1`, gameId: id, source: "// the source", createdAt: options.madeAt ?? 100 });
  finishCheck(database, `${id}-v1`, { ok: true, bundle: "// the bundle", about: { title, players: { min: 2, max: 5 } } }, 2);
  if (options.description !== undefined) setDescription(database, id, options.description);
  if (options.publish !== false) publish(database, id, `${id}-v1`);
}

/** An account with a display name, and a session: the cookie that signs a request in as it. */
function account(id: string, email: string, name: string): string {
  createAccount(database, { id, email, createdAt: 1, avatar: AVATAR });
  setDisplayName(database, id, name, name.toLowerCase());
  const token = `token-of-${id}`;
  createSession(database, { tokenHash: createHash("sha256").update(token).digest("hex"), accountId: id, createdAt: 1, expiresAt: 9e9 });
  return `__Host-session=${token}`;
}

async function call(method: string, path: string, options: { body?: unknown; cookie?: string } = {}): Promise<{ status: number; body: unknown; text: string; headers: Headers }> {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { ...(method === "GET" ? {} : { origin: SITE, "content-type": "application/json" }), ...(options.cookie === undefined ? {} : { cookie: options.cookie }) },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  const text = await response.text();
  return { status: response.status, body: JSON.parse(text) as unknown, text, headers: response.headers };
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "profiles-"));
  await mkdir(join(root, "client"));
  await mkdir(join(root, "games"));
  await writeFile(join(root, "client/index.html"), "<!doctype html><title>BoilerGames</title>");
  await writeFile(join(root, "games/games.json"), "[]");
});
afterAll(async () => {
  await rm(root, { recursive: true });
});

let ada: string;
let grace: string;
beforeEach(async () => {
  database = openDatabase({ file: IN_MEMORY, log: () => undefined });
  ada = account("a1", ADA_EMAIL, "Ada");
  grace = account("g1", "grace@purdue.edu", "Grace");
  game("older", "a1", "Old One", { madeAt: 100, description: "An old Game." });
  game("newer", "a1", "New One", { madeAt: 200 });
  game("private", "a1", "Never Published", { publish: false });
  game("down", "a1", "Taken Down", { madeAt: 300 });
  takeDown(database, "down", 400);
  game("hers", "g1", "Someone Else's");
  addPlay(database, { gameId: "older" });
  server = createServer({ clientDist: join(root, "client"), gamesDist: join(root, "games"), siteOrigin: SITE, frameUrl: "https://play.test/v1/", database });
  await new Promise<void>((resolve) => server.http.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.http.address() as AddressInfo).port}`;
});
afterEach(async () => {
  await server.close();
  database.close();
});

test("a Profile is the Creator's name, their description and their published Games, newest first, and nothing else: no email", async () => {
  expect((await call("POST", "/api/me/description", { body: { description: "I make Games about arguing." }, cookie: ada })).status).toBe(200);
  // Asked by nobody in particular, and by the Creator: the same answer.
  for (const cookie of [undefined, ada]) {
    const reply = await call("GET", "/api/profiles/Ada", cookie === undefined ? {} : { cookie });
    expect(reply.status).toBe(200);
    expect(reply.headers.get("cache-control")).toBe("no-cache");
    expect(reply.body).toEqual({
      name: "Ada",
      description: "I make Games about arguing.",
      avatar: AVATAR,
      games: [
        { id: "newer", playId: "newer-v1", title: "New One", players: { min: 2, max: 5 }, description: "", creator: "Ada", creatorAvatar: AVATAR, madeBy: "Uploaded", publishedAt: 200, plays: 0, votes: 0 },
        { id: "older", playId: "older-v1", title: "Old One", players: { min: 2, max: 5 }, description: "An old Game.", creator: "Ada", creatorAvatar: AVATAR, madeBy: "Uploaded", publishedAt: 100, plays: 1, votes: 0 },
      ],
    });
    // Not the email, and not the account's id either: nothing but the keys above.
    for (const secret of [ADA_EMAIL, "a1", "the source", "the bundle"]) expect(reply.text).not.toContain(secret);
    expect(reply.text).not.toMatch(/email|purdue\.edu|admin|session|created/i);
  }
});

const descriptionOf = async (name: string) => ((await call("GET", `/api/profiles/${encodeURIComponent(name)}`)).body as { description: string }).description;

test("an account with no published Games still has a Profile, with an empty description until one is written", async () => {
  account("n1", "nobody@purdue.edu", "Nobody Yet");
  game("unshown", "n1", "Not Out Yet", { publish: false });
  expect(await call("GET", "/api/profiles/Nobody%20Yet")).toEqual(expect.objectContaining({ status: 200, body: { name: "Nobody Yet", description: "", avatar: AVATAR, games: [] } }));
});

test("there is no Profile for a name nobody has, and none is found by an account's id or email: an account with no display name has no Profile", async () => {
  createAccount(database, { id: "new1", email: "new@purdue.edu", createdAt: 1 });
  const unknown = await call("GET", "/api/profiles/nobody-at-all");
  expect(unknown).toEqual(expect.objectContaining(NOT_FOUND));
  expect(unknown.headers.get("cache-control")).toBe("no-store");
  for (const path of ["new1", "a1", "new%40purdue.edu", encodeURIComponent(ADA_EMAIL), "null", "%20"]) expect(await call("GET", `/api/profiles/${path}`), path).toEqual(expect.objectContaining(NOT_FOUND));
});

test("a Profile is found by its Creator's display name however its capitals are typed, and by a name with a space or a slash in it", async () => {
  account("w1", "wren@purdue.edu", "Wren / Halloway");
  for (const typed of ["ada", "ADA", "%EF%BC%A1da", "%20Ada%20"]) expect(((await call("GET", `/api/profiles/${typed}`)).body as { name: string }).name, typed).toBe("Ada");
  expect(((await call("GET", `/api/profiles/${encodeURIComponent("Wren / Halloway")}`)).body as { name: string }).name).toBe("Wren / Halloway");
});

test("only the signed-in account writes its own description: it is trimmed, kept as written, told back to it, and nobody else's changes", async () => {
  const written = `  <b>Second-year</b> & "usually" near the vending machines. https://example.com  `;
  const reply = await call("POST", "/api/me/description", { body: { description: written }, cookie: ada });
  expect(reply.status).toBe(200);
  expect(reply.body).toEqual({ account: { id: "a1", email: ADA_EMAIL, displayName: "Ada", description: written.trim(), avatar: AVATAR } });
  expect(reply.headers.get("cache-control")).toBe("no-store");
  expect(((await call("GET", "/api/me", { cookie: ada })).body as { account: unknown }).account).toEqual({ id: "a1", email: ADA_EMAIL, displayName: "Ada", description: written.trim(), avatar: AVATAR });
  expect(await descriptionOf("Ada")).toBe(written.trim());
  expect(await descriptionOf("Grace")).toBe("");

  expect(await call("POST", "/api/me/description", { body: { description: "Hello" } })).toEqual(expect.objectContaining({ status: 401, body: { error: "Sign in first." } }));
  expect(await call("POST", "/api/me/description", { body: { description: 7 }, cookie: grace })).toEqual(expect.objectContaining({ status: 400, body: { error: "Send a description." } }));
  // It can be emptied again.
  expect((await call("POST", "/api/me/description", { body: { description: "   " }, cookie: ada })).status).toBe(200);
  expect(await descriptionOf("Ada")).toBe("");
});

test(`a description is at most ${PROFILE_DESCRIPTION_MAX} characters`, async () => {
  expect((await call("POST", "/api/me/description", { body: { description: "é".repeat(PROFILE_DESCRIPTION_MAX) }, cookie: ada })).status).toBe(200);
  const tooLong = await call("POST", "/api/me/description", { body: { description: "é".repeat(PROFILE_DESCRIPTION_MAX + 1) }, cookie: ada });
  expect(tooLong).toEqual(expect.objectContaining({ status: 400, body: { error: `A Profile's description may be at most ${PROFILE_DESCRIPTION_MAX} characters.` } }));
  expect(await descriptionOf("Ada")).toBe("é".repeat(PROFILE_DESCRIPTION_MAX));
});

test("a description with a blocked word is refused, the refusal says which word, and the old description stays", async () => {
  await call("POST", "/api/me/description", { body: { description: "I make Games." }, cookie: ada });
  // Folded as everywhere: capitals, accents and a plural don't hide the word.
  for (const text of ["I make Games, you twat.", "Such TWÁTS, all of you", "x_twat_99"]) {
    const reply = await call("POST", "/api/me/description", { body: { description: text }, cookie: ada });
    expect(reply, text).toEqual(expect.objectContaining({ status: 400, body: { error: `Your Profile's description has a word the site doesn't allow: "twat". Change it and try again.` } }));
  }
  // A harmless word that only contains one passes.
  expect((await call("POST", "/api/me/description", { body: { description: "I study in Scunthorpe." }, cookie: grace })).status).toBe(200);
  expect(await descriptionOf("Ada")).toBe("I make Games.");
});

test("a description can't be written from another site's page", async () => {
  const response = await fetch(`${base}/api/me/description`, { method: "POST", headers: { origin: "https://evil.example", "content-type": "application/json", cookie: ada }, body: JSON.stringify({ description: "Hello" }) });
  expect(response.status).toBe(403);
  expect(await descriptionOf("Ada")).toBe("");
});

test("removing an account removes its Profile, and nobody else's", async () => {
  await call("POST", "/api/me/description", { body: { description: "Soon gone." }, cookie: ada });
  expect(removeAccount(database, ADA_EMAIL)?.accounts).toBe(1);
  expect(await call("GET", "/api/profiles/Ada")).toEqual(expect.objectContaining(NOT_FOUND));
  expect(((await call("GET", "/api/profiles/Grace")).body as { games: { id: string }[] }).games.map((entry) => entry.id)).toEqual(["hers"]);
});

test("the name the Library gives as a Game's Creator is the name their Profile is found by", async () => {
  const library = (await call("GET", "/api/library")).body as { id: string; creator: string }[];
  for (const entry of library) {
    const profile = (await call("GET", `/api/profiles/${encodeURIComponent(entry.creator)}`)).body as { name: string; games: { id: string }[] };
    expect(profile.name).toBe(entry.creator);
    expect(profile.games.map((game) => game.id)).toContain(entry.id);
  }
  expect(library.map((entry) => entry.id).sort()).toEqual(["hers", "newer", "older"]);
});

test("the Profile's and the account's pages are served, and the site tells the pages how long a description may be", async () => {
  for (const path of ["/profile/Ada", "/profile/Wren%20%2F%20Halloway", "/account", "/account/avatar"]) {
    const response = await fetch(`${base}${path}`);
    expect(response.status, path).toBe(200);
    expect(await response.text()).toContain("<title>BoilerGames</title>");
  }
  expect(((await call("GET", "/api/config")).body as { lengths: Record<string, number> }).lengths["profileDescriptionMax"]).toBe(PROFILE_DESCRIPTION_MAX);
});
