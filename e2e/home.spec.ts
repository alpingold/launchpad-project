// The restyled pages people play on, in a real browser: what only a browser can show. The home
// page at a laptop's width and a phone's, its shelf of Games, a Player's colour on the Screen and
// on their own phone, and "Try now" after a phone loses its connection or a Screen can't reach the Room.
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.js";
import { APP } from "./origins.js";
import { joinPhone, openScreen, PHONE, startGame } from "./site-helpers.js";

const LAPTOP = { viewport: { width: 1280, height: 800 } };

const top = async (page: Page, name: string) => (await page.getByRole("region", { name }).boundingBox())!;

test("on a laptop the home page offers the Host's door first, beside joining", async ({ another }) => {
  const page = await (await another("laptop", LAPTOP)).newPage();
  await page.goto(APP);
  const [host, join] = [await top(page, "For the Host"), await top(page, "On your phone")];
  expect(host.x).toBeLessThan(join.x);
  expect(Math.abs(host.y - join.y)).toBeLessThan(2);
  await expect(page.getByRole("link", { name: "Open a Room", exact: true })).toHaveAttribute("href", "/screen");
  await expect(page.getByText("not on a phone")).toBeHidden();
  await expect(page.getByText("Type the Room Code from the Screen. No account needed.")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
});

test("on a phone the home page puts joining first, and tells a Host to use a laptop with a way to open a Room anyway", async ({ another }) => {
  const phone = await (await another("phone", PHONE)).newPage();
  await phone.goto(APP);
  const [host, join] = [await top(phone, "For the Host"), await top(phone, "On your phone")];
  expect(join.y + join.height).toBeLessThanOrEqual(host.y);
  await expect(phone.getByText("Do this on the laptop that is plugged into the TV, not on a phone.")).toBeVisible();
  await expect(phone.getByText("Type the Room Code from the Screen. No account needed.")).toBeVisible();
  await expect(phone.getByRole("link", { name: "Open a Room here anyway" })).toHaveAttribute("href", "/screen");
  // The Join button is at least 56 pixels tall and as wide as its door.
  const button = (await phone.getByRole("button", { name: "Join" }).boundingBox())!;
  expect(button.height).toBeGreaterThanOrEqual(56);
  expect(button.width).toBeGreaterThan(join.width * 0.8);
  expect(await phone.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
});

test("a Room Code typed on the home page is carried to the phone's page, which asks only for a name", async ({ context, another }) => {
  const { screen, code } = await openScreen(context);
  const phone = await (await another("phone", PHONE)).newPage();
  await phone.goto(APP);
  await expect(phone.getByRole("button", { name: "Join" })).toBeDisabled();
  await phone.getByLabel("Room Code").fill(code.toLowerCase());
  await phone.getByRole("button", { name: "Join" }).click();
  await expect(phone).toHaveURL(`${APP}/play?code=${code}`);
  await expect(phone.getByLabel("Room Code")).toHaveValue(code);
  await phone.getByLabel("Your name").fill("Ada");
  await phone.getByRole("button", { name: "Join" }).click();
  await expect(phone.getByRole("heading", { name: "You're in" })).toBeVisible();
  await expect(screen.locator(".screen-seat")).toHaveCount(1);
});

test("a refused Room Code leaves the code and the name in the join form, and the name is still there after leaving", async ({ context, another }) => {
  const { code } = await openScreen(context);
  const wrong = code === "ZZZZ" ? "YYYY" : "ZZZZ";
  const phone = await (await another("phone", PHONE)).newPage();
  await phone.goto(`${APP}/play`);
  await phone.getByLabel("Room Code").fill(wrong);
  await phone.getByLabel("Your name").fill("Bram");
  await phone.getByRole("button", { name: "Join" }).click();
  await expect(phone.getByText("There's no Room with that code.")).toBeVisible();
  await expect(phone.getByLabel("Room Code")).toHaveValue(wrong);
  await expect(phone.getByLabel("Your name")).toHaveValue("Bram");

  // Fixing the code is all it takes.
  await phone.getByLabel("Room Code").fill(code);
  await phone.getByRole("button", { name: "Join" }).click();
  await expect(phone.getByRole("heading", { name: "You're in" })).toBeVisible();
  await phone.getByRole("button", { name: "Leave the Room" }).click();
  await expect(phone.getByText("You left the Room.")).toBeVisible();
  await expect(phone.getByLabel("Your name")).toHaveValue("Bram");
});

test("the home page lists the first Games of the Library, in the Library's order, and says how many there are", async ({ another }) => {
  const page = await (await another("laptop", LAPTOP)).newPage();
  // The Library page is the other witness: its list as it first shows it, and its count.
  await page.goto(`${APP}/library`);
  await expect(page.locator(".library-card h2").first()).toBeVisible();
  const inLibrary = await page.locator(".library-card h2").allTextContents();
  const count = /^(\d+) Games$/.exec((await page.getByRole("status").textContent()) ?? "")?.[1];
  expect(Number(count)).toBe(inLibrary.length);

  await page.goto(APP);
  await expect(page.locator(".home-card-title")).toHaveText(inLibrary.slice(0, 4));
  await expect(page.getByRole("link", { name: `See all ${count} Games in the Library` })).toHaveAttribute("href", "/library");
  // The site's own Games say so.
  await expect(page.getByRole("listitem", { name: "Allotments", exact: true })).toContainText("made by BoilerGames");
  await expect(page.getByRole("listitem", { name: "Allotments", exact: true })).toContainText("Official");
  await page.getByRole("link", { name: "Allotments", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Allotments" })).toBeVisible();
});

test("with no Games in the Library the home page shows no shelf and still works", async ({ another }) => {
  const page = await (await another("laptop", LAPTOP)).newPage();
  await page.route("**/api/library", (route) => route.fulfill({ json: [] }));
  await page.goto(APP);
  await expect(page.getByRole("link", { name: "Open a Room", exact: true })).toBeVisible();
  await expect(page.getByLabel("Room Code")).toBeVisible();
  await expect(page.getByText("From the Library")).toHaveCount(0);
  await expect(page.locator(".home-card")).toHaveCount(0);
});

const colour = (page: Page, selector: string, name: string) => page.locator(selector).filter({ hasText: name }).first().evaluate((strip) => getComputedStyle(strip).backgroundColor);

test("a Player's colour is the same on the Screen's Lobby, on their own phone and on the Screen's result, and never inside a Game", async ({ context, another }) => {
  const { screen, code } = await openScreen(context);
  const phones = [await joinPhone(another, code, "Ada"), await joinPhone(another, code, "Ben"), await joinPhone(another, code, "Cy")];
  const onScreen: string[] = [];
  for (const [index, name] of ["Ada", "Ben", "Cy"].entries()) {
    onScreen.push(await colour(screen, ".screen-seat .seat-strip", name));
    expect(await colour(phones[index]!, ".play-who .seat-strip", name), name).toBe(onScreen[index]);
  }
  // The first three Seats: spike yellow, pink, green.
  expect(onScreen).toEqual(["rgb(255, 210, 31)", "rgb(255, 93, 147)", "rgb(73, 224, 140)"]);
  // The phone's Lobby says which Seat is theirs and how many Players are in.
  await expect(phones[1]!.locator(".play-fact").filter({ hasText: "Your Seat" })).toContainText("2");
  await expect(phones[1]!.locator(".play-fact").filter({ hasText: "Players" })).toContainText("3 of 16 Seats");

  // The Game the Host picks is named on every phone's Lobby, and on a phone that joins afterwards.
  await expect(phones[1]!.getByText("The Host is picking a Game.")).toBeVisible();
  await screen.getByRole("button", { name: "Choose Sum It Up", exact: true }).click();
  for (const phone of phones) await expect(phone.locator(".play-fact").filter({ hasText: "Chosen" })).toContainText("Sum It Up");
  const dee = await joinPhone(another, code, "Dee");
  await expect(dee.locator(".play-fact").filter({ hasText: "Chosen" })).toContainText("Sum It Up");
  await screen.getByRole("button", { name: "Choose Allotments", exact: true }).click();
  await expect(dee.locator(".play-fact").filter({ hasText: "Chosen" })).toContainText("Allotments");

  // During a Match the Game's Look has the Stage and the Controller: no strip in either, and the
  // band at the top of the phone still has the Player's own.
  await startGame(screen, "Sum It Up");
  await expect(phones[0]!.locator(".kit-view")).toBeVisible();
  await expect(screen.locator(".seat-strip")).toHaveCount(0);
  await expect(phones[0]!.locator(".kit-view .seat-strip")).toHaveCount(0);
  expect(await colour(phones[0]!, ".play-who .seat-strip", "Ada")).toBe(onScreen[0]);
  // What the Game draws on is its own Look's background, not the site's stage black.
  const stage = "rgb(15, 14, 12)";
  expect(await phones[0]!.locator(".kit-view").evaluate((view) => getComputedStyle(view).backgroundColor)).not.toBe(stage);
  expect(await screen.locator(".screen-stage-space").evaluate((space) => getComputedStyle(space).backgroundColor)).not.toBe(stage);

  await screen.getByRole("button", { name: "Stop" }).click();
  await expect(screen.locator(".screen-result")).toContainText("Sum It Up was stopped");
  for (const [index, name] of ["Ada", "Ben", "Cy"].entries()) expect(await colour(screen, ".screen-seat .seat-strip", name), name).toBe(onScreen[index]);
  await expect(phones[0]!.getByRole("heading", { name: "Sum It Up was stopped" })).toBeVisible();
});

test("a phone that loses its connection says its Seat is kept, and Try now brings it back", async ({ context, another }) => {
  const { code } = await openScreen(context);
  // The phone's socket goes through here, so the test can cut it and keep it cut.
  let cut = false;
  const routes: { close(): Promise<void> }[] = [];
  const phone = await (await another("Ada", PHONE)).newPage();
  await phone.routeWebSocket(/\/ws$/, async (ws) => {
    if (cut) return void (await ws.close());
    const server = ws.connectToServer();
    routes.push({ close: async () => (await ws.close(), await server.close()) });
  });
  await phone.goto(`${APP}/play?code=${code}`);
  await phone.getByLabel("Your name").fill("Ada");
  await phone.getByRole("button", { name: "Join" }).click();
  await expect(phone.getByRole("heading", { name: "You're in" })).toBeVisible();

  cut = true;
  for (const route of routes.splice(0)) await route.close();
  await expect(phone.getByRole("heading", { name: "Lost the connection" })).toBeVisible();
  await expect(phone.getByText("Your Seat is kept")).toBeVisible();
  // The name and the Room Code stay where they were.
  await expect(phone.locator(".play-who")).toContainText("Ada");
  await expect(phone.locator(".play-room")).toContainText(code);
  // A way home if it never comes back, and no Leave: a leave couldn't be sent.
  await expect(phone.getByRole("link", { name: "Go to the home page" })).toHaveAttribute("href", "/");
  await expect(phone.getByRole("button", { name: "Leave the Room" })).toHaveCount(0);
  // Still cut: Try now tries, and the notice stays.
  await phone.getByRole("button", { name: "Try now" }).click();
  await expect(phone.getByRole("heading", { name: "Lost the connection" })).toBeVisible();

  cut = false;
  await phone.getByRole("button", { name: "Try now" }).click();
  await expect(phone.getByRole("heading", { name: "You're in" })).toBeVisible();
  await expect(phone.getByRole("button", { name: "Try now" })).toHaveCount(0);
});

test("a Screen that can't reach the Room says it is still trying, with Try now and a way home, and Try now opens the Lobby once it can", async ({ another }) => {
  const screen = await (await another("Screen", LAPTOP)).newPage();
  // The site's pages and its answers come through; the Room's socket is refused until `cut` is lifted.
  let cut = true;
  let refused = 0;
  await screen.routeWebSocket(/\/ws$/, async (ws) => {
    if (cut) return void (refused++, await ws.close());
    ws.connectToServer();
  });
  await screen.clock.install();
  await screen.goto(`${APP}/screen`);
  await expect(screen.getByText("Opening a Room…")).toBeVisible();
  // The site has answered and the socket is being tried: from here the page waits its few seconds.
  await expect.poll(() => refused).toBeGreaterThan(0);
  // Nothing new for the first few seconds: a Room that opens in that time shows only its Lobby.
  await expect(screen.getByRole("button", { name: "Try now" })).toHaveCount(0);

  await screen.clock.runFor(6_000);
  await expect(screen.getByRole("heading", { name: "Can't reach the Room yet" })).toBeVisible();
  await expect(screen.getByText("Trying again every few seconds")).toBeVisible();
  // Still a waiting page, not an error page.
  await expect(screen.getByText("Opening a Room…")).toBeVisible();
  await expect(screen.getByRole("link", { name: "Go to the home page" })).toHaveAttribute("href", "/");

  // Still refused: Try now tries, and the notice stays.
  await screen.getByRole("button", { name: "Try now" }).click();
  await expect(screen.getByRole("heading", { name: "Can't reach the Room yet" })).toBeVisible();

  cut = false;
  await screen.getByRole("button", { name: "Try now" }).click();
  await expect(screen.getByLabel("Room Code")).toHaveText(/^[A-HJ-NP-Z]{4}$/);
  await expect(screen.getByRole("button", { name: "Try now" })).toHaveCount(0);
  await expect(screen.getByRole("heading", { name: "Can't reach the Room yet" })).toHaveCount(0);
});
