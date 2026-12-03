// Avatars on the real site: a new account already has one; its owner changes it part by part in
// the editor, watching it change, and saves it; then it is on their Profile, beside their name in
// the Library and on their Game's page, for a signed-out stranger too. And the editor on a phone:
// one column, every choice large enough for a thumb, the preview in sight all the way down.
import type { Locator, Page } from "@playwright/test";
import { BEST_WORD, settles, signInFromMyGames, someone, uploadGame, versionLine } from "./creator-helpers.js";
import { expect, test } from "./fixtures.js";
import { APP } from "./origins.js";
import { PHONE } from "./site-helpers.js";

/** How a drawn Avatar is marked: its seven choices, "head-eyes-mouth-brows-nose-face-background". */
const choicesOf = async (avatar: Locator) => ((await avatar.getAttribute("data-avatar")) ?? "").split("-").map(Number);
const preview = (page: Page) => page.getByRole("img", { name: "Your Avatar as it is now" });
const choice = (page: Page, part: string, name: string) => page.getByRole("group", { name: part, exact: true }).getByRole("button", { name, exact: true });

test("a new account has an Avatar; its owner changes it in the editor and saves it; it shows on their Profile, in the Library and on their Game's page", async ({ context, another }, info) => {
  const { email, name } = someone(info.project.name);
  const page = context.pages()[0] ?? (await context.newPage());
  await signInFromMyGames(page, email, name);

  // The account's page shows the random Avatar the account was made with: seven choices, each within its range.
  await page.goto(`${APP}/account`);
  const first = await choicesOf(page.getByRole("img", { name: "Your Avatar", exact: true }));
  expect(first).toHaveLength(7);
  [6, 6, 6, 4, 4, 8, 8].forEach((options, at) => {
    expect(Number.isInteger(first[at])).toBe(true);
    expect(first[at]).toBeGreaterThanOrEqual(0);
    expect(first[at]).toBeLessThan(options);
  });

  // The editor opens on it, with nothing to save yet.
  await page.getByRole("link", { name: "Change your Avatar" }).click();
  await expect(page).toHaveURL(`${APP}/account/avatar`);
  await expect(page.getByRole("heading", { name: "Your Avatar" })).toBeVisible();
  expect(await choicesOf(preview(page))).toEqual(first);
  await expect(page.getByRole("button", { name: "Save Avatar" })).toBeDisabled();

  // Choosing a part changes the preview at once, and every other row is drawn with it.
  const head = first[0] === 5 ? { name: "Gem", at: 4 } : { name: "Ghost", at: 5 };
  await choice(page, "Head", head.name).click();
  await expect(choice(page, "Head", head.name)).toHaveAttribute("aria-pressed", "true");
  expect(await choicesOf(preview(page))).toEqual([head.at, ...first.slice(1)]);
  for (const eyes of await page.getByRole("group", { name: "Eyes" }).locator(".site-avatar").all()) expect((await choicesOf(eyes))[0]).toBe(head.at);
  const background = first[6] === 3 ? { name: "Baize", at: 4 } : { name: "Night", at: 3 };
  await choice(page, "Background colour", background.name).click();
  const chosen = [head.at, ...first.slice(1, 6), background.at];
  expect(await choicesOf(preview(page))).toEqual(chosen);

  // Saved, it is still there after the page is loaded again, and the top bar draws it beside the name.
  await page.getByRole("button", { name: "Save Avatar" }).click();
  await expect(page.getByRole("status")).toContainText("Your Avatar is saved.");
  await expect(page.getByRole("button", { name: "Save Avatar" })).toBeDisabled();
  await page.reload();
  await expect(preview(page)).toHaveAttribute("data-avatar", chosen.join("-"));
  await expect(page.locator(".site-nav .site-creator .site-avatar")).toHaveAttribute("data-avatar", chosen.join("-"));

  // Random rolls another, which is not saved until Save is pressed.
  for (let roll = 0; roll < 5 && (await preview(page).getAttribute("data-avatar")) === chosen.join("-"); roll++) await page.getByRole("button", { name: "Random" }).click();
  await expect(preview(page)).not.toHaveAttribute("data-avatar", chosen.join("-"));
  await expect(page.getByRole("button", { name: "Save Avatar" })).toBeEnabled();

  // Their Profile draws the saved one, and offers the way back to the editor.
  await page.goto(`${APP}/profile/${encodeURIComponent(name)}`);
  await expect(page.getByRole("img", { name: `${name}'s Avatar` })).toHaveAttribute("data-avatar", chosen.join("-"));
  await expect(page.getByRole("link", { name: "Change your Avatar" })).toHaveAttribute("href", "/account/avatar");

  // They publish a Game: the Avatar is beside their name in the Library and on the Game's page.
  await page.goto(`${APP}/my/games`);
  await uploadGame(page, BEST_WORD.replace('title: "Best Word"', `title: ${JSON.stringify(`Faces ${name}`)}`));
  await settles(page, 1, "Ready");
  await versionLine(page, 1).getByRole("button", { name: "Publish" }).click();
  await expect(versionLine(page, 1)).toContainText("Published");
  const gameId = decodeURIComponent(new URL(page.url()).pathname.split("/").at(-1) ?? "");

  // A stranger, signed out, on a phone: the same Avatar everywhere, no way to change it, nothing fetched to draw it.
  const strangers = await another("stranger", PHONE);
  await strangers.clearCookies();
  const stranger = await strangers.newPage();
  const pictures: string[] = [];
  stranger.on("request", (request) => {
    if (request.resourceType() === "image") pictures.push(request.url());
  });
  await stranger.goto(`${APP}/library`);
  const row = stranger.getByRole("listitem", { name: `Faces ${name}` });
  await expect(row.locator(".site-creator .site-avatar")).toHaveAttribute("data-avatar", chosen.join("-"));
  await expect(row.getByRole("link", { name, exact: true })).toHaveAttribute("href", `/profile/${encodeURIComponent(name)}`);
  // An Official game has no Creator and no Avatar.
  await expect(stranger.getByRole("listitem", { name: "Allotments" }).locator(".site-avatar")).toHaveCount(0);
  await stranger.goto(`${APP}/library/${encodeURIComponent(gameId)}`);
  await expect(stranger.locator(".library-game-maker .site-avatar")).toHaveAttribute("data-avatar", chosen.join("-"));
  await stranger.goto(`${APP}/profile/${encodeURIComponent(name)}`);
  await expect(stranger.getByRole("img", { name: `${name}'s Avatar` })).toHaveAttribute("data-avatar", chosen.join("-"));
  await expect(stranger.getByRole("link", { name: "Change your Avatar" })).toHaveCount(0);
  expect(await stranger.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
  expect(pictures).toEqual([]);

  // Signed out, the editor only says to sign in.
  await stranger.goto(`${APP}/account/avatar`);
  await expect(stranger.getByText("You're not signed in.")).toBeVisible();
  await expect(stranger.getByRole("button", { name: "Save Avatar" })).toHaveCount(0);
});

test("on a phone the editor is one column for a thumb: every choice is large enough to press, the preview stays in sight, and Save is last", async ({ another }, info) => {
  const { email, name } = someone(`${info.project.name}-phone`);
  const context = await another("thumb", PHONE);
  const page = context.pages()[0] ?? (await context.newPage());
  await signInFromMyGames(page, email, name);
  await page.goto(`${APP}/account/avatar`);
  await expect(preview(page)).toBeVisible();
  const width = page.viewportSize()!.width;
  const height = page.viewportSize()!.height;

  // Nothing runs off the side, and every choice is at least 44 pixels each way and inside the window's width.
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
  const buttons = await page.locator(".avatar-choice").all();
  expect(buttons).toHaveLength(42);
  for (const button of buttons) {
    const box = (await button.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
  }

  // Scrolled to the last row, the preview is still in the window, and it changes when a colour there is pressed.
  const last = choice(page, "Background colour", "Yellow");
  await last.scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: "Save Avatar" }).scrollIntoViewIfNeeded();
  const shown = (await preview(page).boundingBox())!;
  expect(shown.y).toBeGreaterThanOrEqual(0);
  expect(shown.y + shown.height).toBeLessThanOrEqual(height);
  // The preview covers none of the row being pressed.
  expect((await last.boundingBox())!.y).toBeGreaterThanOrEqual(shown.y + shown.height);
  const before = await choicesOf(preview(page));
  const other = before[6] === 7 ? { name: "Chalk", at: 6 } : { name: "Yellow", at: 7 };
  await choice(page, "Background colour", other.name).tap();
  expect((await choicesOf(preview(page)))[6]).toBe(other.at);

  // Save comes after every row, the width of the page, and saves.
  const save = page.getByRole("button", { name: "Save Avatar" });
  const saveBox = (await save.boundingBox())!;
  expect(saveBox.y).toBeGreaterThan((await choice(page, "Background colour", "Yellow").boundingBox())!.y);
  expect(saveBox.width).toBeGreaterThan(width * 0.8);
  await save.tap();
  await expect(page.getByRole("status")).toContainText("Your Avatar is saved.");
});

test("on a phone Save Avatar is pinned to the bottom of the window: in reach before any scrolling and at the last row of choices, and it saves", async ({ another }, info) => {
  const { email, name } = someone(`${info.project.name}-pinned`);
  const context = await another("pinned", PHONE);
  const page = context.pages()[0] ?? (await context.newPage());
  await signInFromMyGames(page, email, name);
  await page.goto(`${APP}/account/avatar`);
  await expect(preview(page)).toBeVisible();
  const save = page.getByRole("button", { name: "Save Avatar" });
  // The choices run past the bottom of the window, so there is something to scroll.
  expect(await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight)).toBe(true);

  // Before any scrolling, Save is whole in the window.
  await expect(save).toBeInViewport({ ratio: 1 });

  // Scrolled to the last row, Save is still whole in the window, and it covers none of that row.
  const last = choice(page, "Background colour", "Yellow");
  await last.scrollIntoViewIfNeeded();
  await expect(save).toBeInViewport({ ratio: 1 });
  const lastBox = (await last.boundingBox())!;
  expect(lastBox.y + lastBox.height).toBeLessThanOrEqual((await save.boundingBox())!.y);

  // Back up at the mouths, a choice is pressed, and Save, still in the window, saves it.
  const mouths = page.getByRole("group", { name: "Mouth", exact: true }).getByRole("button");
  const mouth = (await choicesOf(preview(page)))[2] === 0 ? 1 : 0;
  await mouths.nth(mouth).tap();
  await expect(save).toBeInViewport({ ratio: 1 });
  await save.tap();
  await expect(page.getByRole("status")).toContainText("Your Avatar is saved.");
  await page.reload();
  expect((await choicesOf(preview(page)))[2]).toBe(mouth);
});
