// Takes the screenshots the README and the architecture tour show, into docs/images/, from the site
// as it is: a local server, run the way the live one is (only the four listed Official games), that
// the browser reaches as boilergames.party, so the Screen shows the address phones really go to.
//
//   npm run build && node scripts/site-shots.mjs
//
// Nothing here touches the live site: Chromium is told that boilergames.party is this computer
// (--host-resolver-rules), and the database is in memory. It uses the Chromium the browser tests
// already installed (@playwright/test), so it needs nothing new.
//
// Not taken here, so kept as they are in docs/images/: the AI maker's Concept page and the failed
// Generation (both from the development stand-in for the AI, taken by e2e/screenshots.spec.ts), and
// the Screen's and a phone's "still trying" notices.
import { chromium } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { start } from "../server/dist/start.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "docs", "images");
mkdirSync(out, { recursive: true });

const SITE = "http://boilergames.party";
const PORT = 4300;
const FRAME_PORT = 4301;
const LAPTOP = { viewport: { width: 1440, height: 900 } };
const SCREEN = { viewport: { width: 1280, height: 720 } };
const SCREEN_1080P = { viewport: { width: 1920, height: 1080 } };
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 2 };
const GAME = "Read the Room";

// The server, as `npm run dev` runs it, with the AI maker on its fake (the Library needs no maker,
// but the site is then as it is live).
const secrets = mkdtempSync(join(tmpdir(), "site-shots-"));
writeFileSync(join(secrets, "key-secret"), randomBytes(32).toString("hex"));
const server = await start({
  HOST: "127.0.0.1",
  PORT: String(PORT),
  FRAME_PORT: String(FRAME_PORT),
  SITE_ORIGIN: SITE,
  FRAME_URL: `http://127.0.0.1:${FRAME_PORT}/v1/`,
  GENAI_BASE_URL: "fake",
  KEY_SECRET_FILE: join(secrets, "key-secret"),
});
const browser = await chromium.launch({ args: [`--host-resolver-rules=MAP boilergames.party:80 127.0.0.1:${PORT}`] });

async function shoot(page, name) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(out, `${name}.png`) });
  console.log(`docs/images/${name}.png`);
}

async function open(options, path) {
  const page = await (await browser.newContext(options)).newPage();
  await page.goto(`${SITE}${path}`);
  return page;
}

async function seat(code, name) {
  const phone = await open(PHONE, "/play");
  await phone.getByLabel("Room Code").fill(code);
  await phone.getByLabel("Your name").fill(name);
  await phone.getByRole("button", { name: "Join" }).click();
  await phone.locator(".play-lobby").waitFor();
  return phone;
}

/** Taps the number `n` on a Read the Room phone. */
async function tap(phone, n) {
  await phone.locator('.kit-view svg [role="button"]').nth(n).click();
}

try {
  // The home page, and a Game's page in the Library.
  const home = await open(LAPTOP, "/");
  await home.locator(".home-card").first().waitFor();
  await shoot(home, "home");
  await home.goto(`${SITE}/library/read-the-room`);
  await home.getByRole("link", { name: "Host this Game" }).waitFor();
  await shoot(home, "library-game");

  // A Room: the Screen at 1080p with seven Players, one of them away, and the Game chosen.
  const screen = await open(SCREEN_1080P, "/screen");
  const code = ((await screen.getByLabel("Room Code").textContent()) ?? "").trim();
  const phones = [];
  for (const name of ["Maya", "Jordan", "Priya", "Sam", "Aisha", "Leo", "Kenji"]) phones.push(await seat(code, name));
  await phones.pop().context().close();
  await screen.getByRole("button", { name: `Choose ${GAME}`, exact: true }).click();
  await shoot(screen, "screen-lobby");
  await shoot(phones[2], "phone-lobby");

  // The Match: two Players have answered, Maya is about to.
  await screen.setViewportSize(SCREEN.viewport);
  await screen.getByRole("button", { name: `Start ${GAME}`, exact: true }).click();
  await screen.locator(".screen-match .kit-view").waitFor();
  for (const phone of phones) await phone.locator(".kit-view").waitFor();
  await tap(phones[1], 7);
  await tap(phones[2], 3);
  await shoot(screen, "screen-match");
  await shoot(phones[0], "phone-match");

  // For the README: the Screen with Maya's phone beside it, as one picture.
  const picture = (name) => `data:image/png;base64,${readFileSync(join(out, `${name}.png`)).toString("base64")}`;
  const both = await (await browser.newContext({ viewport: { width: 1720, height: 800 } })).newPage();
  await both.setContent(`<!DOCTYPE html><body style="margin:0;background:#0f0e0c;display:flex;gap:40px;align-items:center;padding:40px;width:max-content">
    <img src="${picture("screen-match")}" style="width:1280px;display:block;border:2px solid #34302a">
    <img src="${picture("phone-match")}" style="height:720px;display:block;border:2px solid #57514a;border-radius:24px"></body>`);
  await both.waitForFunction(() => [...document.images].every((image) => image.complete));
  const size = await both.evaluate(() => ({ width: document.body.scrollWidth, height: document.body.scrollHeight }));
  await both.setViewportSize(size);
  await shoot(both, "match-with-phone");
} finally {
  await browser.close();
  await server.close();
  rmSync(secrets, { recursive: true, force: true });
}
