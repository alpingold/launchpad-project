// Screenshots of the site for the owner, not a test: the Lobby, and each Official game mid-Match on
// the Screen and on a phone, in each Game's own Look and in the site's default Look. Runs only when
// asked: SCREENSHOTS=1 npx playwright test -c e2e/playwright.config.ts screenshots --project=chromium
// The pictures go to .scratch/rewrite/screenshots/ (kept out of git), or to the folder SHOTS_DIR names.
import type { BrowserContext, Page } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { FAKE_FAIL } from "../server/src/generations/dev-fake.js";
import { BEST_WORD, BROKEN, NEWER, settles, someone, uploadGame, versionLine } from "./creator-helpers.js";
import { expect, test } from "./fixtures.js";
import { sentMail } from "./mail.js";
import { APP } from "./origins.js";
import { startGame } from "./site-helpers.js";

const OUT = process.env["SHOTS_DIR"] !== undefined ? `${process.env["SHOTS_DIR"].replace(/\/$/, "")}/` : fileURLToPath(new URL("../.scratch/rewrite/screenshots/", import.meta.url));
const SCREEN = { viewport: { width: 1280, height: 720 } };
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 2 };

test.skip(process.env["SCREENSHOTS"] !== "1", "only when asked: SCREENSHOTS=1");

async function shoot(page: Page, name: string): Promise<void> {
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${OUT}${name}.png` });
}

/** The Screen, optionally with every Game's Look taken out of /api/library, so the site's default is used. */
async function openScreen(another: (name: string, options?: object) => Promise<BrowserContext>, look: "own" | "default"): Promise<{ screen: Page; code: string }> {
  const context = await another(`screen-${look}`, SCREEN);
  const screen = context.pages()[0] ?? (await context.newPage());
  if (look === "default") {
    await screen.route("**/api/library", async (route) => {
      const listing = (await (await route.fetch()).json()) as { look?: unknown }[];
      await route.fulfill({ json: listing.map(({ look: _look, ...rest }) => rest) });
    });
  }
  await screen.goto(`${APP}/screen`);
  const code = ((await screen.getByLabel("Room Code").textContent()) ?? "").trim();
  return { screen, code };
}

async function join(another: (name: string, options?: object) => Promise<BrowserContext>, code: string, name: string, look: string): Promise<Page> {
  const context = await another(`${name}-${look}`, PHONE);
  const phone = context.pages()[0] ?? (await context.newPage());
  await phone.goto(`${APP}/play`);
  await phone.getByLabel("Room Code").fill(code);
  await phone.getByLabel("Your name").fill(name);
  await phone.getByRole("button", { name: "Join" }).click();
  await expect(phone.locator(".play-lobby")).toBeVisible();
  return phone;
}

async function scribble(phone: Page): Promise<void> {
  const box = (await phone.locator(".kit-pad-surface").boundingBox())!;
  const at = (x: number, y: number) => phone.mouse.move(box.x + box.width * x, box.y + box.height * y, { steps: 6 });
  await at(0.2, 0.75);
  await phone.mouse.down();
  await at(0.5, 0.2);
  await at(0.8, 0.75);
  await at(0.2, 0.75);
  await phone.mouse.up();
}

for (const look of ["own", "default"] as const) {
  test(`screenshots, ${look} Look`, async ({ another }) => {
    test.setTimeout(180_000);
    const { screen, code } = await openScreen(another, look);
    const [ada, ben, cy] = [await join(another, code, "Ada", look), await join(another, code, "Ben", look), await join(another, code, "Cy", look)];
    if (look === "own") {
      await shoot(screen, "lobby-screen");
      await shoot(ada!, "lobby-phone");
    }

    // Sum It Up: writing, then voting.
    await startGame(screen, "Sum It Up");
    await expect(ben!.locator(".kit-text-input")).toBeVisible();
    await ada!.locator(".kit-text-input input").fill("soggy");
    await ada!.locator(".kit-text-input button").click();
    await shoot(screen, `sum-it-up-${look}-screen-writing`);
    await ben!.locator(".kit-text-input input").fill("regret");
    await shoot(ben!, `sum-it-up-${look}-phone-writing`);
    await ben!.locator(".kit-text-input button").click();
    await cy!.locator(".kit-text-input input").fill("perfection");
    await cy!.locator(".kit-text-input button").click();
    await expect(ada!.locator(".kit-row")).toBeVisible();
    await shoot(screen, `sum-it-up-${look}-screen-voting`);
    await shoot(ada!, `sum-it-up-${look}-phone-voting`);
    await screen.getByRole("button", { name: "Stop" }).click();

    // Scribble Pick: drawing, then picking.
    await startGame(screen, "Scribble Pick");
    await expect(ada!.locator(".kit-pad")).toBeVisible();
    await scribble(ada!);
    await shoot(ada!, `scribble-pick-${look}-phone-drawing`);
    await shoot(screen, `scribble-pick-${look}-screen-drawing`);
    for (const phone of [ada!, ben!, cy!]) {
      if ((await phone.locator(".kit-pad").count()) === 0) continue;
      await scribble(phone);
      await phone.getByRole("button", { name: "Send" }).click();
    }
    await expect(screen.locator(".kit-drawing")).toBeVisible();
    await shoot(screen, `scribble-pick-${look}-screen-picking`);
    for (const phone of [ada!, ben!, cy!]) {
      if ((await phone.locator(".kit-row").count()) > 0) {
        await shoot(phone, `scribble-pick-${look}-phone-picking`);
        break;
      }
    }
    await screen.getByRole("button", { name: "Stop" }).click();

    // Allotments: a few turns in.
    await startGame(screen, "Allotments");
    for (let turn = 0; turn < 7; turn++) {
      for (const phone of [ada!, ben!, cy!]) {
        const plot = phone.locator('.kit-picture [role="button"]');
        if ((await plot.count()) > 0) {
          await plot.nth((turn * 5) % (await plot.count())).click();
          await screen.waitForTimeout(150);
          break;
        }
      }
    }
    await shoot(screen, `allotments-${look}-screen`);
    for (const phone of [ada!, ben!, cy!]) {
      if ((await phone.locator('.kit-picture [role="button"]').count()) > 0) {
        await shoot(phone, `allotments-${look}-phone-your-turn`);
      } else {
        await shoot(phone, `allotments-${look}-phone-waiting`);
      }
    }
    await screen.getByRole("button", { name: "Stop" }).click();
    if (look === "own") await shoot(screen, "lobby-screen-after-a-match");
  });
}

/** Sixteen characters each, the longest a name may be; the first comes twice, so one gets " (2)". */
const LONG_NAMES = ["Alexandria Jones", "Bartholomew Ross", "Christopherson B", "Dorothea Marquez", "Evangeline Pratt", "Fitzgerald Moore", "Guinevere Holmes", "Alexandria Jones"];
const NARROW = { viewport: { width: 320, height: 640 }, hasTouch: true, deviceScaleFactor: 2 };

test("screenshots, crowded: the most Players, the longest names and words, a narrow phone", async ({ another }) => {
  test.setTimeout(240_000);
  const { screen, code } = await openScreen(another, "own");
  const phones: Page[] = [];
  for (const [i, name] of LONG_NAMES.entries()) {
    const context = await another(`crowded-${i}`, NARROW);
    const phone = context.pages()[0] ?? (await context.newPage());
    await phone.goto(`${APP}/play`);
    await phone.getByLabel("Room Code").fill(code);
    await phone.getByLabel("Your name").fill(name);
    await phone.getByRole("button", { name: "Join" }).click();
    await expect(phone.locator(".play-lobby")).toBeVisible();
    phones.push(phone);
  }
  await shoot(screen, "crowded-lobby-screen");

  // Sum It Up, 8 Players, every word 24 characters: the vote has 7 long buttons.
  await startGame(screen, "Sum It Up");
  for (const [i, phone] of phones.entries()) {
    await phone.locator(".kit-text-input input").fill(`${"abcdefgh"[i]}${"extraordinarilywordy"}xyz`.slice(0, 24));
    await phone.locator(".kit-text-input button").click();
  }
  await expect(phones[0]!.locator(".kit-row").first()).toBeVisible();
  await shoot(screen, "crowded-sum-it-up-screen-voting");
  await shoot(phones[0]!, "crowded-sum-it-up-phone-voting");
  await screen.getByRole("button", { name: "Stop" }).click();

  // Scribble Pick, 8 Players: the picking Screen and a narrow phone's four choices.
  await startGame(screen, "Scribble Pick");
  for (const phone of phones) {
    await expect(phone.locator(".kit-pad")).toBeVisible();
    await scribble(phone);
    await phone.getByRole("button", { name: "Send" }).click();
  }
  await expect(screen.locator(".kit-drawing")).toBeVisible();
  await shoot(screen, "crowded-scribble-pick-screen-picking");
  for (const phone of phones) {
    if ((await phone.locator(".kit-row").count()) > 0) {
      await shoot(phone, "crowded-scribble-pick-phone-picking");
      break;
    }
  }
  await screen.getByRole("button", { name: "Stop" }).click();

  // Allotments holds 6: two phones leave the Room first.
  for (const phone of phones.slice(6)) await phone.getByRole("button", { name: "Leave the Room" }).click();
  await startGame(screen, "Allotments");
  for (let turn = 0; turn < 12; turn++) {
    for (const phone of phones.slice(0, 6)) {
      const plot = phone.locator('.kit-picture [role="button"]');
      if ((await plot.count()) > 0) {
        await plot.nth((turn * 7) % (await plot.count())).click();
        await screen.waitForTimeout(150);
        break;
      }
    }
  }
  await shoot(screen, "crowded-allotments-screen");
  await shoot(phones[0]!, "crowded-allotments-phone");
});

const LAPTOP = { viewport: { width: 1440, height: 900 } };

/** The whole page, however long: for pages that scroll. */
async function shootAll(page: Page, name: string): Promise<void> {
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${OUT}${name}.png`, fullPage: true });
}

test("screenshots, the pages people play on: home, the Screen and the phone, from joining to the result", async ({ another }) => {
  test.setTimeout(240_000);
  // Home, at a laptop's width and a phone's.
  const laptop = await (await another("home-laptop", LAPTOP)).newPage();
  await laptop.goto(APP);
  await expect(laptop.locator(".home-card").first()).toBeVisible();
  await shootAll(laptop, "home-laptop");
  const homePhone = await (await another("home-phone", PHONE)).newPage();
  await homePhone.goto(APP);
  await expect(homePhone.locator(".home-card").first()).toBeVisible();
  await shootAll(homePhone, "home-phone");

  // The Screen's Lobby, empty, then with Players; the phone's join form and Lobby.
  const { screen, code } = await openScreen(another, "own");
  await shoot(screen, "screen-lobby-empty");
  const joining = await (await another("joining", PHONE)).newPage();
  await joining.goto(`${APP}/play`);
  await shoot(joining, "phone-join-empty");
  await joining.getByLabel("Room Code").fill(code);
  await joining.getByLabel("Your name").fill("Priya");
  await shoot(joining, "phone-join-filled");
  await joining.getByRole("button", { name: "Join" }).click();
  await expect(joining.locator(".play-lobby")).toBeVisible();
  const priya = joining;
  const others: Page[] = [];
  for (const name of ["Marco", "Jun", "Dima", "Ava K.", "Teo", "Hana"]) others.push(await join(another, code, name, "play"));
  // Dima's phone goes away: the strip turns grey.
  await others[2]!.context().close();
  await expect(screen.locator('.screen-seat[data-connected="false"]')).toHaveCount(1);
  await shoot(screen, "screen-lobby-nothing-chosen");
  await screen.getByRole("button", { name: "Choose Sum It Up", exact: true }).click();
  await shoot(screen, "screen-lobby-chosen");
  await shoot(priya, "phone-lobby");
  await screen.setViewportSize({ width: 1920, height: 1080 });
  await shoot(screen, "screen-lobby-chosen-1080p");
  await screen.setViewportSize({ width: 1280, height: 720 });

  // A Match: the site's band, and the Game's own Look below it.
  await startGame(screen, "Sum It Up");
  await expect(priya.locator(".kit-text-input")).toBeVisible();
  await shoot(screen, "screen-match");
  await shoot(priya, "phone-match");
  // Someone who arrives now, in a Game that takes no latecomers, waits; Sum It Up takes them, so use the next Game for that.
  const players = [priya, ...others.filter((_, index) => index !== 2)];
  for (const [index, phone] of players.entries()) {
    await phone.locator(".kit-text-input input").fill(["soggy", "regret", "perfection", "lanterns", "pickles", "thunder"][index]!);
    await phone.locator(".kit-text-input button").click();
  }
  // Play it out: everyone votes each round until the Screen is back in its Lobby with a result.
  for (let round = 0; round < 300 && (await screen.locator(".screen-result").count()) === 0; round++) {
    for (const phone of players) {
      const input = phone.locator(".kit-text-input input");
      if ((await input.count()) > 0) {
        await input.fill(`word${round}`);
        await phone.locator(".kit-text-input button").click();
        continue;
      }
      const button = phone.locator("button.kit-button:not([disabled])");
      if ((await button.count()) > 0) await button.first().click();
    }
    await screen.waitForTimeout(700);
  }
  await expect(screen.locator(".screen-result")).toBeVisible();
  await shootAll(screen, "screen-result");
  await shoot(priya, "phone-result");
  await screen.setViewportSize({ width: 1920, height: 1080 });
  await shootAll(screen, "screen-result-1080p");
  await screen.setViewportSize({ width: 1280, height: 720 });

  // A latecomer to a Game that doesn't take them.
  await startGame(screen, "Scribble Pick");
  await expect(priya.locator(".kit-pad")).toBeVisible();
  await shoot(priya, "phone-match-drawing");
  const late = await (await another("late", PHONE)).newPage();
  await late.goto(`${APP}/play?code=${code}`);
  await late.getByLabel("Your name").fill("Kofi");
  await late.getByRole("button", { name: "Join" }).click();
  await expect(late.getByRole("heading", { name: "You have a Seat" })).toBeVisible();
  await shoot(late, "phone-latecomer");
  await screen.getByRole("button", { name: "Stop" }).click();
  await expect(screen.locator(".screen-result")).toContainText("was stopped");
  await shootAll(screen, "screen-result-stopped");
  await shoot(priya, "phone-result-stopped");

  // A phone that lost its connection.
  const lost = await (await another("lost", PHONE)).newPage();
  let cut = false;
  const routes: { close(): Promise<void> }[] = [];
  await lost.routeWebSocket(/\/ws$/, async (ws) => {
    if (cut) return void (await ws.close());
    const server = ws.connectToServer();
    routes.push({ close: async () => (await ws.close(), await server.close()) });
  });
  await lost.goto(`${APP}/play?code=${code}`);
  await lost.getByLabel("Your name").fill("Odalys");
  await lost.getByRole("button", { name: "Join" }).click();
  await expect(lost.locator(".play-lobby")).toBeVisible();
  cut = true;
  for (const route of routes.splice(0)) await route.close();
  await expect(lost.getByRole("heading", { name: "Lost the connection" })).toBeVisible();
  await shoot(lost, "phone-lost-connection");

  // A wrong code on the join form.
  const wrong = await (await another("wrong", PHONE)).newPage();
  await wrong.goto(`${APP}/play`);
  await wrong.getByLabel("Room Code").fill(code === "ZZZZ" ? "YYYY" : "ZZZZ");
  await wrong.getByLabel("Your name").fill("Bram");
  await wrong.getByRole("button", { name: "Join" }).click();
  await expect(wrong.locator(".page-notice")).toBeVisible();
  await shoot(wrong, "phone-join-wrong-code");

  // The Screen when no Room could be opened, and a Host's Lobby on a phone.
  const cant = await (await another("cant", SCREEN)).newPage();
  await cant.route("**/api/config", (route) => route.fulfill({ status: 500, body: "no" }));
  await cant.goto(`${APP}/screen`);
  await expect(cant.getByRole("heading", { name: "Can't open a Room right now" })).toBeVisible();
  await shoot(cant, "screen-cant-open");
  // The Screen whose first requests worked, but whose Room's socket is refused.
  const unreached = await (await another("unreached", SCREEN)).newPage();
  let refused = 0;
  await unreached.routeWebSocket(/\/ws$/, (ws) => (refused++, ws.close()));
  await unreached.clock.install();
  await unreached.goto(`${APP}/screen`);
  await expect.poll(() => refused).toBeGreaterThan(0);
  await unreached.clock.runFor(6_000);
  await expect(unreached.getByRole("heading", { name: "Can't reach the Room yet" })).toBeVisible();
  await shoot(unreached, "screen-cant-reach");
  const hostPhone = await (await another("host-phone", PHONE)).newPage();
  await hostPhone.goto(`${APP}/screen`);
  await expect(hostPhone.getByLabel("Room Code")).toBeVisible();
  await shootAll(hostPhone, "screen-lobby-on-a-phone");
});

/** One page at a laptop's width and at a phone's, the whole page each time. */
async function shootBoth(page: Page, name: string): Promise<void> {
  await page.setViewportSize(LAPTOP.viewport);
  await shootAll(page, `${name}-laptop`);
  await page.setViewportSize(PHONE.viewport);
  await shootAll(page, `${name}-phone`);
  await page.setViewportSize(LAPTOP.viewport);
}

test("screenshots, the Library and the Creator's pages: signing in, My Games, a Game, the AI maker, privacy, the account", async ({ another }, info) => {
  test.setTimeout(300_000);
  const page = await (await another("creator-pages", LAPTOP)).newPage();
  const { email, name } = someone(info.project.name);

  // Signing in: asking, the check-your-email page, the link's page, a display name.
  await page.goto(`${APP}/my/games`);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.getByLabel("Purdue email").fill(email);
  await shootBoth(page, "sign-in");
  await page.getByRole("button", { name: "Email me a link" }).click();
  await expect(page.getByRole("status")).toBeVisible();
  await shootBoth(page, "sign-in-check-your-email");
  const link = /http:\S+/.exec((await sentMail()).filter((message) => message.to === email).at(-1)?.text ?? "")?.[0] ?? "";
  await page.goto(link);
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await shootBoth(page, "sign-in-the-links-page");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByLabel("Display name")).toBeVisible();
  await page.getByLabel("Display name").fill(name);
  await shootBoth(page, "sign-in-display-name");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "My Games" })).toBeVisible();
  // The same link again: it was used.
  const used = await (await another("used-link", PHONE)).newPage();
  await used.goto(link);
  await used.getByRole("button", { name: "Sign in" }).click();
  await expect(used.getByRole("alert")).toBeVisible();
  await shootAll(used, "sign-in-link-ran-out-phone");

  // My Games, empty; then a Game with three Versions: one published, one failed, one newer.
  await expect(page.getByText("You haven't made or uploaded a Game yet.")).toBeVisible();
  await shootBoth(page, "my-games-empty");
  await uploadGame(page, BEST_WORD);
  await settles(page, 1, "Ready");
  await page.getByLabel("Description").fill("Everyone writes one word for the prompt, then the room votes for the best.");
  await page.getByRole("button", { name: "Save the description" }).click();
  await versionLine(page, 1).getByRole("button", { name: "Publish" }).click();
  await expect(versionLine(page, 1)).toContainText("Published");
  for (const [number, source, state] of [[2, BROKEN, "Failed its check"], [3, NEWER, "Ready"]] as const) {
    await page.getByLabel("Or paste the code").fill(source);
    await page.getByRole("button", { name: "Upload this Version" }).click();
    await settles(page, number, state);
  }
  await versionLine(page, 3).getByRole("button", { name: "See what changed" }).click();
  await expect(page.locator(".my-diff")).toBeVisible();
  await shootBoth(page, "my-game");
  const gameId = decodeURIComponent(new URL(page.url()).pathname.split("/").at(-1) ?? "");

  // The key, and the AI maker: an idea, its Concept to review, a Generation that is ready and one that failed.
  await page.goto(`${APP}/my/genai-key`);
  await expect(page.getByText("No key is saved.")).toBeVisible();
  await shootBoth(page, "key-none-saved");
  await page.getByLabel("GenAI Studio key").fill(`sk-shots-${Date.now().toString(36)}-7Q2F`);
  await page.getByRole("button", { name: "Save the key" }).click();
  await expect(page.getByText("Your key ending in 7Q2F is saved.")).toBeVisible();
  await shootBoth(page, "key-saved");
  await page.goto(`${APP}/make/ai`);
  await page.getByLabel("Your idea").fill("Everyone gets a pretend $100 and bids in secret on silly objects. The highest bid wins the object, but the lowest bidder decides what it is secretly worth.");
  await shootBoth(page, "ai-describe-an-idea");
  await page.getByRole("button", { name: "Draft a Concept" }).click();
  await expect(page.getByRole("status")).toContainText("Waiting on you", { timeout: 15_000 });
  await shootBoth(page, "generation-concept-to-review");
  await page.getByRole("button", { name: "Cancel this Generation…" }).click();
  await shootBoth(page, "generation-cancel-asks");
  await page.getByRole("button", { name: "Keep going" }).click();
  await page.getByRole("button", { name: "Approve and make the Game" }).click();
  await expect(page.getByRole("status")).toContainText("Ready", { timeout: 60_000 });
  await shootBoth(page, "generation-ready");
  await page.goto(`${APP}/make/ai`);
  await page.getByLabel("Your idea").fill(`A game that can't be designed ${FAKE_FAIL}`);
  await page.getByRole("button", { name: "Draft a Concept" }).click();
  await expect(page.getByRole("status")).toContainText("Failed", { timeout: 15_000 });
  await shootBoth(page, "generation-failed");
  await page.getByRole("link", { name: "Try again with this idea" }).click();
  await expect(page.getByLabel("Your idea")).not.toHaveValue("");
  await shootBoth(page, "ai-make-try-again");
  await page.goto(`${APP}/my/games`);
  await expect(page.locator(".site-row").first()).toBeVisible();
  await shootBoth(page, "my-games");
  await page.goto(`${APP}/make`);
  await expect(page.getByRole("textbox", { name: "The prompt" })).toBeVisible();
  await shootBoth(page, "make");

  // The Library: whole, searched, a search with no match; a Game's page; privacy.
  await page.goto(`${APP}/library`);
  await expect(page.locator(".library-card").first()).toBeVisible();
  await shootBoth(page, "library");
  await page.getByLabel("Search").fill("word");
  await shootBoth(page, "library-searched");
  await page.getByLabel("Search").fill("karaoke");
  await shootBoth(page, "library-no-match");
  await page.goto(`${APP}/library/${encodeURIComponent(gameId)}`);
  await expect(page.getByRole("link", { name: "Host this Game" })).toBeVisible();
  await shootBoth(page, "library-game");
  await page.goto(`${APP}/library/sum-it-up`);
  await expect(page.getByRole("link", { name: "Host this Game" })).toBeVisible();
  await shootBoth(page, "library-game-official");
  await page.goto(`${APP}/library/no-such-game`);
  await expect(page.getByRole("alert")).toBeVisible();
  await shootBoth(page, "library-game-not-found");
  // The Creator's own Profile, with the Game they published.
  await page.goto(`${APP}/profile/${encodeURIComponent(name)}`);
  await expect(page.locator(".profile-head")).toBeVisible();
  await shootBoth(page, "profile");
  await page.goto(`${APP}/privacy`);
  await shootBoth(page, "privacy");

  // The account: the name and description, then the Profile card; the Avatar's editor, and on a phone
  // the window itself mid-scroll, where Save Avatar stays pinned; the home page signed in, with its top bar.
  await page.goto(`${APP}/account`);
  await expect(page.getByRole("heading", { name: "Your Profile" })).toBeVisible();
  await shootBoth(page, "account");
  await page.goto(`${APP}/account/avatar`);
  await expect(page.getByRole("button", { name: "Save Avatar" })).toBeVisible();
  await shootBoth(page, "account-avatar");
  await page.setViewportSize(PHONE.viewport);
  await page.getByRole("button", { name: "Random" }).click();
  await page.getByRole("group", { name: "Mouth", exact: true }).scrollIntoViewIfNeeded();
  await shoot(page, "account-avatar-phone-scrolled");
  await page.setViewportSize(LAPTOP.viewport);
  await page.goto(APP);
  await expect(page.locator(".home-card").first()).toBeVisible();
  await shootBoth(page, "home-signed-in");
});
