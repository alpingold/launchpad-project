// When a new release is installed: the real deploy/check-release.sh, run as the server's timer runs
// it once a minute, against a fake GitHub (which names the newest release), a fake site (which says
// how many Rooms are open), a fake installer (which only writes down what it was asked to install)
// and a fake clock. Nothing here reaches the real GitHub or a real server.
import { execFile } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { WebSocket } from "ws";
import { createServer as createSiteServer, OPEN_ROOMS_PATH, WEBSOCKET_PATH } from "./index.js";

const SCRIPT = fileURLToPath(new URL("../../deploy/check-release.sh", import.meta.url));
const RUNNING = "a".repeat(40);
const NEW = "b".repeat(40);
const NEWER = "c".repeat(40);
/** A moment in UTC, as the script's clock: seconds since 1970. */
const at = (utc: string) => String(Date.parse(`${utc}Z`) / 1000);

/** What the fake site answers when asked how many Rooms are open: a body, or nothing at all. */
type SiteAnswer = { readonly open: number } | { readonly status: number; readonly body: string } | "down";

let root: string;
let fakes: Server;
let fakesAt: string;
/** The release the fake GitHub calls the newest. */
let latest: string;
let site: SiteAnswer;
/** Whether the fake installer succeeds. */
let installWorks: boolean;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "release-wait-"));
  await mkdir(join(root, "current"));
  await writeFile(join(root, "current/RELEASE"), `${RUNNING}\n`);
  // The fake installer: writes down the release it was given, and fails if told to.
  await writeFile(join(root, "install"), `#!/bin/bash\necho "$1" >> "${root}/installed"\n[ ! -e "${root}/install-fails" ]\n`);
  await chmod(join(root, "install"), 0o755);
  latest = NEW;
  site = { open: 0 };
  installWorks = true;
  fakes = createServer((request, response) => {
    if (request.url === "/github/releases/latest/download/RELEASE") return void response.end(`${latest}\n`);
    if (request.url === `/site${OPEN_ROOMS_PATH}` && site !== "down") {
      if ("open" in site) return void response.end(JSON.stringify({ open: site.open }));
      return void response.writeHead(site.status).end(site.body);
    }
    response.writeHead(404).end("Not found");
  });
  await new Promise<void>((resolve) => fakes.listen(0, "127.0.0.1", resolve));
  fakesAt = `http://127.0.0.1:${(fakes.address() as AddressInfo).port}`;
});

afterEach(async () => {
  fakes.closeAllConnections();
  await new Promise<void>((resolve) => fakes.close(() => resolve()));
  await rm(root, { recursive: true });
});

/** One run of the check, as the timer makes each minute. Returns what it printed and how it ended. */
async function check(now: string, realSite?: string): Promise<{ readonly code: number; readonly said: string }> {
  if (installWorks) await rm(join(root, "install-fails"), { force: true });
  else await writeFile(join(root, "install-fails"), "");
  // A site that is down: an address nothing listens on, so the connection itself is refused.
  const siteAt = realSite ?? (site === "down" ? "http://127.0.0.1:1" : `${fakesAt}/site`);
  const env = { PATH: process.env["PATH"] ?? "", BOILERGAMES_REPO: `${fakesAt}/github`, BOILERGAMES_ROOT: root, BOILERGAMES_SITE: siteAt, BOILERGAMES_INSTALL: join(root, "install"), BOILERGAMES_NOW: now };
  return new Promise((resolve) => {
    execFile("bash", [SCRIPT], { env }, (error, stdout, stderr) => resolve({ code: error === null ? 0 : Number(error.code), said: stdout + stderr }));
  });
}

/** Every release the installer was asked to install, in order. */
async function installed(): Promise<string[]> {
  const text = await readFile(join(root, "installed"), "utf8").catch(() => "");
  return text.split("\n").filter((line) => line !== "");
}

describe("a new release, checked for once a minute", () => {
  test("is installed at once when no Room is open", async () => {
    site = { open: 0 };
    expect((await check(at("2026-12-01T20:00:00"))).code).toBe(0);
    expect(await installed()).toEqual([NEW]);
  });

  test("nothing is installed when the newest release is the one running, Rooms or no Rooms", async () => {
    latest = RUNNING;
    await check(at("2026-12-01T20:00:00"));
    expect(await installed()).toEqual([]);
  });

  test("holds while a Room is open, minute after minute, and is installed on the first check that finds none", async () => {
    site = { open: 2 };
    const first = await check(at("2026-12-01T20:00:00"));
    expect(first.code).toBe(0);
    // Said once, when the wait begins, so the server's log says why nothing happened...
    expect(first.said).toContain("2 Rooms open");
    // ...and not again every minute.
    expect((await check(at("2026-12-01T20:01:00"))).said).toBe("");
    site = { open: 1 };
    await check(at("2026-12-02T03:30:00"));
    await check(at("2026-12-02T09:59:59"));
    expect(await installed()).toEqual([]);
    site = { open: 0 };
    await check(at("2026-12-02T09:59:59"));
    expect(await installed()).toEqual([NEW]);
  });

  test("is installed at 10:00 UTC though a Room is still open, if it has been waiting", async () => {
    site = { open: 1 };
    await check(at("2026-12-01T20:00:00"));
    await check(at("2026-12-02T09:59:00"));
    expect(await installed()).toEqual([]);
    const atTen = await check(at("2026-12-02T10:00:00"));
    expect(await installed()).toEqual([NEW]);
    expect(atTen.said).toContain("10:00 UTC");
  });

  test("a release that arrives after 10:00 UTC, in the day or the evening, waits for the next morning's, not the one already past", async () => {
    site = { open: 1 };
    await check(at("2026-12-01T10:00:30"));
    await check(at("2026-12-01T23:59:00"));
    await check(at("2026-12-02T09:59:59"));
    expect(await installed()).toEqual([]);
    await check(at("2026-12-02T10:00:05"));
    expect(await installed()).toEqual([NEW]);
  });

  test("a release that arrives just before 10:00 UTC waits only until 10:00: the installer never waits past it", async () => {
    site = { open: 1 };
    await check(at("2026-12-01T09:59:10"));
    expect(await installed()).toEqual([]);
    await check(at("2026-12-01T10:00:10"));
    expect(await installed()).toEqual([NEW]);
  });

  test("a newer release that replaces a waiting one doesn't start the wait again", async () => {
    site = { open: 1 };
    await check(at("2026-12-01T20:00:00"));
    latest = NEWER;
    await check(at("2026-12-02T09:00:00"));
    expect(await installed()).toEqual([]);
    await check(at("2026-12-02T10:00:00"));
    expect(await installed()).toEqual([NEWER]);
  });

  test("each release has its own wait: after one is installed, the next one waits afresh", async () => {
    site = { open: 1 };
    await check(at("2026-12-01T20:00:00"));
    await check(at("2026-12-02T10:00:00"));
    expect(await installed()).toEqual([NEW]);
    // The fake installer doesn't switch releases, so do what the real one does.
    await writeFile(join(root, "current/RELEASE"), `${NEW}\n`);
    await check(at("2026-12-02T10:01:00"));
    latest = NEWER;
    await check(at("2026-12-02T11:00:00"));
    await check(at("2026-12-03T09:59:00"));
    expect(await installed()).toEqual([NEW]);
    await check(at("2026-12-03T10:00:00"));
    expect(await installed()).toEqual([NEW, NEWER]);
  });
});

describe("a site that doesn't say how many Rooms are open", () => {
  test("a site that doesn't answer at all has no Rooms to protect: the release is installed", async () => {
    site = "down";
    await check(at("2026-12-01T20:00:00"));
    expect(await installed()).toEqual([NEW]);
  });

  test("a running release from before the question existed answers 404: the release is installed", async () => {
    site = { status: 404, body: "Not found" };
    await check(at("2026-12-01T20:00:00"));
    expect(await installed()).toEqual([NEW]);
  });

  test("an answer that isn't a count is no reason to hold a release back for a day: it is installed", async () => {
    site = { status: 200, body: "<!doctype html><title>BoilerGames</title>" };
    await check(at("2026-12-01T20:00:00"));
    expect(await installed()).toEqual([NEW]);
  });
});

test("the real site's answer is one the installer understands: it holds for a Room opened on the real server", async () => {
  await mkdir(join(root, "games"));
  await writeFile(join(root, "games/games.json"), "[]");
  const real = createSiteServer({ clientDist: root, gamesDist: join(root, "games"), siteOrigin: "https://boilergames.test", frameUrl: "https://play.boilergames.test/v1/" });
  await new Promise<void>((resolve) => real.http.listen(0, "127.0.0.1", resolve));
  const realAt = `127.0.0.1:${(real.http.address() as AddressInfo).port}`;
  try {
    const screen = new WebSocket(`ws://${realAt}${WEBSOCKET_PATH}`, { origin: "https://boilergames.test" });
    await new Promise((resolve, reject) => screen.once("open", resolve).once("error", reject));
    const opened = new Promise((resolve) => screen.once("message", resolve));
    screen.send(JSON.stringify({ type: "openRoom", v: 1 }));
    await opened;
    await check(at("2026-12-01T20:00:00"), `http://${realAt}`);
    expect(await installed()).toEqual([]);
    const closed = new Promise((resolve) => screen.once("close", resolve));
    screen.send(JSON.stringify({ type: "closeRoom" }));
    await closed;
    await check(at("2026-12-01T20:01:00"), `http://${realAt}`);
    expect(await installed()).toEqual([NEW]);
  } finally {
    await real.close();
  }
});

describe("a release that fails to install", () => {
  test("is remembered and not tried again, as before, whether it waited or not", async () => {
    installWorks = false;
    site = { open: 1 };
    await check(at("2026-12-01T20:00:00"));
    site = { open: 0 };
    expect((await check(at("2026-12-01T20:05:00"))).code).toBe(1);
    installWorks = true;
    expect((await check(at("2026-12-01T20:06:00"))).code).toBe(0);
    expect(await installed()).toEqual([NEW]);
  });
});
