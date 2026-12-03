// The site's AI maker, against the development fake (nothing leaves this machine) and the real
// Playtest in a child process: an idea to a Concept, edited and approved, to a Game that is published
// and says AI-made in the Library; a failed Generation with its reason in plain words and each problem
// once, and its idea tried again from the AI maker; and a cancel that asks first. At phone width,
// with no page scrolling sideways.
import type { Locator, Page } from "@playwright/test";
import { FAKE_CHANGED, FAKE_FAIL } from "../server/src/generations/dev-fake.js";
import { BEST_WORD, signInFromMyGames, someone, uploadGame, versionLine } from "./creator-helpers.js";
import { expect, test } from "./fixtures.js";
import { APP } from "./origins.js";

const scrollsSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

/** Saves a key from My Games, where its link is with the Games made with the AI, and comes back. */
async function saveAKey(page: Page): Promise<void> {
  await page.getByRole("region", { name: "Made with the AI" }).getByRole("link", { name: "Your GenAI Studio key" }).click();
  await page.getByLabel("GenAI Studio key").fill(`sk-e2e-${Date.now().toString(36)}-MAKE`);
  await page.getByRole("button", { name: "Save the key" }).click();
  await expect(page.getByText("Your key ending in MAKE is saved.")).toBeVisible();
  await page.getByRole("navigation").getByRole("link", { name: "My Games" }).click();
}

/** From My Games: describes an idea and lands on its Generation's page. */
async function makeFromIdea(page: Page, idea: string): Promise<void> {
  await page.getByRole("link", { name: "Make a Game with the AI" }).click();
  await expect(page.getByRole("heading", { name: "Describe your Game" })).toBeVisible();
  await page.getByLabel("Your idea").fill(idea);
  expect(await scrollsSideways(page)).toBe(false);
  await page.getByRole("button", { name: "Draft a Concept" }).click();
  await expect(page).toHaveURL(/\/my\/generations\/[^/]+$/);
}

test("an idea becomes a Concept, edited and approved, then a Game that is published as AI-made", async ({ context }, info) => {
  const page = context.pages()[0] ?? (await context.newPage());
  await page.setViewportSize({ width: 390, height: 844 });
  const { email, name } = someone(info.project.name);
  await signInFromMyGames(page, email, name);
  await saveAKey(page);
  await makeFromIdea(page, "A game where everyone taps their phone, and then votes.");

  // The fake drafts at once; the page asks again until the Concept is there to read.
  await expect(page.getByRole("status")).toHaveText("Waiting on you: read the Concept, change it if you like, and approve it.", { timeout: 15_000 });
  await expect(page.getByLabel("Title")).toHaveValue("Tap Vote");
  await expect(page.getByRole("group", { name: "Phase 2 (vote)" })).toBeVisible();
  expect(await scrollsSideways(page)).toBe(false);

  const title = `Taps ${name.slice(2)}`;
  await page.getByLabel("Title").fill(title);
  await page.getByRole("button", { name: "Approve and make the Game" }).click();
  // The real Playtest checks the Game: a second or two, and the page asks every few seconds.
  await expect(page.getByRole("status")).toHaveText("Ready: the Game passed its check.", { timeout: 60_000 });
  const track = page.getByRole("list").filter({ has: page.getByText("Drafting the Concept") });
  await expect(track.getByRole("listitem")).toHaveText(["Drafting the Concept: a usable Concept", "Writing the Game: written", "Checking the Game: passed"]);
  expect(await scrollsSideways(page)).toBe(false);

  // A Game like any other on My Games: its title is the edited one, and it can be published.
  await page.getByRole("link", { name: "Go to the Game" }).click();
  await versionLine(page, 1).getByRole("button", { name: "Publish" }).click();
  await expect(versionLine(page, 1)).toContainText("Published");
  // My Games lists it twice: as a Game, and as the Generation that made it.
  await page.getByRole("navigation").getByRole("link", { name: "My Games" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: title })).toHaveCount(2);
  await page.goto(`${APP}/library`);
  const card = page.getByRole("listitem", { name: title });
  await expect(card).toContainText("AI-made");
  await card.getByRole("link", { name: title }).click();
  await expect(page.getByText(`AI-made by ${name}`)).toBeVisible();
  expect(await scrollsSideways(page)).toBe(false);
});

test("a Generation that fails says why, and leaves no Game", async ({ context }, info) => {
  const page = context.pages()[0] ?? (await context.newPage());
  await page.setViewportSize({ width: 390, height: 844 });
  const { email, name } = someone(info.project.name);
  await signInFromMyGames(page, email, name);
  await saveAKey(page);
  await makeFromIdea(page, `A game the fake can't design ${FAKE_FAIL}`);
  // The reason in the Creator's words; what the site told the AI only in the steps, and once.
  await expect(page.getByRole("status")).toHaveText("Failed. The AI couldn't write a usable Concept in 3 tries.", { timeout: 15_000 });
  await expect(page.getByRole("listitem").filter({ hasText: "Drafting the Concept: not usable" })).toHaveCount(3);
  const told = page.getByRole("list", { name: "What the site told the AI" });
  await expect(told).toHaveCount(1);
  await expect(told.getByRole("listitem")).toHaveText(["The answer holds no JSON object. Answer with the Concept as one JSON object. (in 3 tries)"]);
  await expect(page.getByText("The same as the last try, shown above.")).toHaveCount(2);
  expect(await scrollsSideways(page)).toBe(false);
  await page.getByRole("navigation").getByRole("link", { name: "My Games" }).click();
  await expect(page.getByText("You haven't made or uploaded a Game yet.")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "A game the fake can't design" })).toContainText("failed");
});

test("a failed Generation's idea can be tried again: the AI maker has it filled in, nothing starts until the Creator presses the button, and another member gets an empty box", async ({ context, another }, info) => {
  const page = context.pages()[0] ?? (await context.newPage());
  await page.setViewportSize({ width: 390, height: 844 });
  const { email, name } = someone(info.project.name);
  await signInFromMyGames(page, email, name);
  await saveAKey(page);
  const idea = `A game of quick sketches the fake can't design ${FAKE_FAIL}`;
  await makeFromIdea(page, idea);
  await expect(page.getByRole("status")).toContainText("Failed.", { timeout: 15_000 });
  const failed = new URL(page.url()).pathname;

  // Every Generation the page starts from here on.
  const started: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/my/generations") started.push(request.url());
  });
  await page.getByRole("link", { name: "Try again with this idea" }).click();
  await expect(page.getByRole("heading", { name: "Describe your Game" })).toBeVisible();
  await expect(page.getByLabel("Your idea")).toHaveValue(idea);
  expect(decodeURIComponent(page.url())).not.toContain("quick sketches");
  expect(await scrollsSideways(page)).toBe(false);
  expect(started).toEqual([]);

  // Ready to change, and the Creator's own click starts it: a new Generation, not the failed one.
  await page.getByLabel("Your idea").fill(`${idea} With teams.`);
  await page.getByRole("button", { name: "Draft a Concept" }).click();
  await expect(page).toHaveURL(/\/my\/generations\/[^/]+$/);
  expect(new URL(page.url()).pathname).not.toBe(failed);
  expect(started).toHaveLength(1);
  await expect(page.locator(".generation-idea")).toHaveText(`${idea} With teams.`);

  // Another member following the same link: their idea box is simply empty, with no error.
  const theirs = await (await another("other-creator")).newPage();
  await theirs.setViewportSize({ width: 390, height: 844 });
  const other = someone(info.project.name);
  await signInFromMyGames(theirs, other.email, other.name);
  await saveAKey(theirs);
  for (const from of [failed.split("/").at(-1) ?? "", "no-such-generation"]) {
    const asked = theirs.waitForResponse((response) => new URL(response.url()).pathname === `/api/my/generations/${from}`);
    await theirs.goto(`${APP}/make/ai?from=${from}`);
    expect((await asked).status()).toBe(404);
    await expect(theirs.getByLabel("Your idea")).toHaveValue("");
    await expect(theirs.getByRole("alert")).toBeHidden();
    await expect(theirs.getByRole("button", { name: "Draft a Concept" })).toBeDisabled();
  }
});

test("cancelling a Generation asks first: Keep going leaves it as it was, and confirming cancels it", async ({ context }, info) => {
  const page = context.pages()[0] ?? (await context.newPage());
  await page.setViewportSize({ width: 390, height: 844 });
  const { email, name } = someone(info.project.name);
  await signInFromMyGames(page, email, name);
  await saveAKey(page);
  await makeFromIdea(page, "A game where everyone taps their phone, and then votes.");
  const waiting = "Waiting on you: read the Concept, change it if you like, and approve it.";
  await expect(page.getByRole("status")).toHaveText(waiting, { timeout: 15_000 });

  const ask = page.getByRole("dialog", { name: "Cancel this Generation" });
  await page.getByRole("button", { name: "Cancel this Generation…" }).click();
  await expect(ask).toContainText("Cancel? It still counts toward today's Generations.");
  expect(await scrollsSideways(page)).toBe(false);
  await ask.getByRole("button", { name: "Keep going" }).click();
  await expect(ask).toBeHidden();
  await expect(page.getByRole("status")).toHaveText(waiting);

  await page.getByRole("button", { name: "Cancel this Generation…" }).click();
  await ask.getByRole("button", { name: "Yes, cancel it" }).click();
  await expect(page.getByRole("status")).toHaveText("Cancelled. You cancelled it.");
  await expect(page.getByRole("button", { name: "Cancel this Generation…" })).toBeHidden();
});

test("the AI changes an uploaded Game: a new Version, not published, whose changed lines can be seen", async ({ context }, info) => {
  const page = context.pages()[0] ?? (await context.newPage());
  await page.setViewportSize({ width: 390, height: 844 });
  const { email, name } = someone(info.project.name);
  await signInFromMyGames(page, email, name);
  await saveAKey(page);
  await uploadGame(page, BEST_WORD);
  await expect(versionLine(page, 1)).toContainText("Ready", { timeout: 30_000 });

  await versionLine(page, 1).getByRole("button", { name: "Ask the AI for a change" }).click();
  await page.getByLabel("What should change?").fill("Give the vote a longer timer.");
  expect(await scrollsSideways(page)).toBe(false);
  await page.getByRole("button", { name: "Ask for the change" }).click();
  await expect(page).toHaveURL(/\/my\/generations\/[^/]+$/);
  await expect(page.getByRole("heading", { name: "A change to your Game" })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("Ready: the Game passed its check.", { timeout: 60_000 });

  await page.getByRole("link", { name: "Go to the Game" }).click();
  await expect(versionLine(page, 2)).toContainText("Ready");
  await expect(versionLine(page, 2)).not.toContainText("Published");
  await versionLine(page, 2).getByRole("button", { name: "See what changed" }).click();
  await expect(versionLine(page, 2).getByText(`${FAKE_CHANGED}Give the vote a longer timer.`)).toBeVisible();
  expect(await scrollsSideways(page)).toBe(false);

  // On My Games, at phone width, a tap anywhere on a row opens it: the Game's, and the Generation's.
  const game = page.url();
  const gameRow = page.getByRole("listitem").filter({ hasText: "Version 2: ready" });
  const generationRow = page.getByRole("listitem").filter({ hasText: "A change: Give the vote a longer timer." });
  await page.getByRole("navigation").getByRole("link", { name: "My Games" }).click();
  await tapNearTheEdge(gameRow, generationRow);
  await expect(page).toHaveURL(game);
  await page.goBack();
  await tapNearTheEdge(generationRow, gameRow);
  await expect(page.getByRole("heading", { name: "A change to your Game" })).toBeVisible();
});

/**
 * Taps a row in its bottom right corner, away from its title, wherever the tap lands. Waits for the
 * other row first: My Games fills in from two lists, and the second would move the first.
 */
async function tapNearTheEdge(row: Locator, other: Locator): Promise<void> {
  await expect(other).toBeVisible();
  await row.scrollIntoViewIfNeeded();
  const box = await row.boundingBox();
  if (box === null) throw new Error("The row isn't on the page.");
  await row.page().mouse.click(box.x + box.width - 4, box.y + box.height - 4);
}
