// A Creator on the real site, in each browser: signs in (the recorded link), uploads a Game, watches
// the real Playtest (in a child process) check it, plays it on a Screen, publishes it, and a stranger
// Hosts it. The Game is Best Word, the SDK's test Game, as a Creator would write it.
import type { BrowserContext, Page } from "@playwright/test";
import { BEST_WORD, BROKEN, NEWER, settles, signInFromMyGames, someone, uploadGame, versionLine } from "./creator-helpers.js";
import { expect, test } from "./fixtures.js";
import { APP } from "./origins.js";
import { joinPhone, playToTheEnd, startGame, type Another } from "./site-helpers.js";

async function uploadVersion(page: Page, source: string, number: number): Promise<void> {
  await page.getByLabel("Or paste the code").fill(source);
  await page.getByRole("button", { name: "Upload this Version" }).click();
  await expect(versionLine(page, number)).toBeVisible();
}

/** A Screen, in `context`, opened at `path`, with its clock ours to move on when everyone waits. */
async function screenAt(context: BrowserContext, path: string): Promise<{ screen: Page; code: string }> {
  const screen = await context.newPage();
  await screen.clock.install();
  await screen.goto(`${APP}${path}`);
  const code = (await screen.getByLabel("Room Code").textContent())?.trim() ?? "";
  expect(code).toMatch(/^[A-HJ-NP-Z]{4}$/);
  return { screen, code };
}

async function threePhones(another: Another, code: string): Promise<Page[]> {
  return [await joinPhone(another, code, "Ada"), await joinPhone(another, code, "Ben"), await joinPhone(another, code, "Cy")];
}

test("a Creator uploads Best Word, plays it from its page, then a broken Version 2 shows its problems and Version 1 still plays", async ({ context, another }, info) => {
  const { email, name } = someone(info.project.name);
  const page = context.pages()[0] ?? (await context.newPage());
  await signInFromMyGames(page, email, name);
  await expect(page.getByText("You haven't made or uploaded a Game yet.")).toBeVisible();
  // Beside Upload: how to write a Game with any AI (/make).
  await expect(page.getByRole("link", { name: "How to write a Game with any AI, or by hand" })).toHaveAttribute("href", "/make");

  await uploadGame(page, BEST_WORD);
  await expect(versionLine(page, 1)).toContainText("Being checked");
  await settles(page, 1, "Ready");
  await expect(page.getByRole("heading", { name: "Best Word" })).toBeVisible();

  // Play it: a Screen with a Room, offering this Version (in a new tab, so the page stays open).
  const playIt = versionLine(page, 1).getByRole("link", { name: "Play it" });
  await expect(playIt).toHaveAttribute("target", "_blank");
  const { screen, code } = await screenAt(context, (await playIt.getAttribute("href")) ?? "");
  await expect(screen.getByRole("region", { name: "Trying out" })).toContainText("Best Word");
  const phones = await threePhones(another, code);
  await screen.getByRole("region", { name: "Trying out" }).getByRole("button", { name: "Start Best Word" }).click();
  await expect(screen.locator(".screen-match .kit-view")).toBeVisible();
  await playToTheEnd(screen, phones);
  await expect(screen.locator(".page-notice")).toHaveText([]);
  await expect(screen.locator(".screen-result")).toContainText("Best Word finished");

  // A broken Version 2: its problems, each with its stage and line. Version 1 is untouched.
  await uploadVersion(page, BROKEN, 2);
  await settles(page, 2, "Failed its check");
  const line = BROKEN.split("\n").findIndex((text) => text.startsWith("const broken")) + 1;
  await expect(versionLine(page, 2).getByRole("listitem")).toHaveText([`Type check, line ${line}: Type 'string' is not assignable to type 'number'.`]);
  await expect(versionLine(page, 2).getByRole("button", { name: "Publish" })).toHaveCount(0);
  await expect(versionLine(page, 1)).toContainText("Ready");
  await screen.getByRole("region", { name: "Trying out" }).getByRole("button", { name: "Start Best Word" }).click();
  await expect(screen.locator(".screen-match .kit-view")).toBeVisible();
  await playToTheEnd(screen, phones);
  await expect(screen.locator(".screen-result")).toContainText("Best Word finished");

  // My Games lists it: its title, not published, and its newest Version's state.
  await page.goto(`${APP}/my/games`);
  await expect(page.getByRole("listitem")).toHaveText([/Best Word\s*Not published\s*Version 2: failed its check/]);
});

test("published, a stranger Hosts it; a newer Version published mid-Match doesn't change that Match; unpublished, it is gone", async ({ context, another }, info) => {
  const { email, name } = someone(info.project.name);
  const page = context.pages()[0] ?? (await context.newPage());
  await signInFromMyGames(page, email, name);
  await uploadGame(page, BEST_WORD);
  await settles(page, 1, "Ready");
  await versionLine(page, 1).getByRole("button", { name: "Publish" }).click();
  await expect(versionLine(page, 1)).toContainText("Published");

  // A Host in another browser, signed out, sees it in the list with its Creator's name. The list is in
  // the Library's order (Votes, then plays, then title), where an Official game is ranked like any
  // other, so this Game is not kept below them: only the three Official games never say "Uploaded".
  const hosts = await another("host");
  await hosts.clearCookies();
  const { screen, code } = await screenAt(hosts, "/screen");
  const games = screen.locator(".screen-games > li");
  const theirs = games.filter({ hasText: `made by ${name}` });
  await expect(theirs).toContainText("Best Word");
  await expect(theirs).toContainText("Uploaded");
  await expect(games.nth(0)).toContainText("Allotments");
  const official = games.filter({ hasText: "made by BoilerGames" });
  // All seven: the browser tests' site lists the three kept only for tests too (global-setup.ts).
  await expect(official).toHaveCount(7);
  await expect(official.filter({ hasText: "Uploaded" })).toHaveCount(0);
  const phones = await threePhones(another, code);
  await startGame(screen, "Best Word");
  await expect(screen.getByText("Write your best word", { exact: true })).toBeVisible();

  // Meanwhile, the Creator uploads a working Version 3 and publishes it.
  await uploadVersion(page, NEWER, 2);
  await settles(page, 2, "Ready");
  await versionLine(page, 2).getByRole("button", { name: "Publish" }).click();
  await expect(versionLine(page, 2)).toContainText("Published");

  // The Host reloads mid-Match: the same Match goes on, on the code it started with.
  await screen.reload();
  await expect(screen.locator(".screen-match .kit-view")).toBeVisible();
  await expect(screen.getByText("Write your best word", { exact: true })).toBeVisible();
  await playToTheEnd(screen, phones);
  await expect(screen.locator(".page-notice")).toHaveText([]);
  await expect(screen.locator(".screen-result")).toContainText("Best Word finished");

  // Unpublished: gone from the list, and the code of each of its Versions refused to the signed-out Host.
  const versionIds = await page.getByRole("link", { name: "Play it" }).evaluateAll((links) => links.map((link) => new URL((link as HTMLAnchorElement).href).searchParams.get("play") ?? ""));
  expect(versionIds).toHaveLength(2);
  for (const id of versionIds) expect(await screen.evaluate(async (versionId) => (await fetch(`/api/games/${versionId}/bundle.js`)).status, id)).toBe(200);
  // A second Match, now on the newer Version, and the Creator unpublishes during it. The Host's
  // Screen has the code already and plays on; a reload can't fetch it any more, and says why.
  await startGame(screen, "Best Word");
  await expect(screen.getByText("Write your best word, newer", { exact: true })).toBeVisible();
  await versionLine(page, 2).getByRole("button", { name: "Unpublish" }).click();
  await expect(versionLine(page, 2)).not.toContainText("Published");
  await screen.reload();
  await expect(screen.locator(".page-notice")).toHaveText(
    "This Game's code can't be loaded: it has been unpublished, or it's an unpublished Version and only its Creator, signed in on this browser, can play it.",
  );
  await expect(games.first()).toBeVisible();
  await expect(theirs).toHaveCount(0);
  for (const phone of phones) await expect(phone.locator(".play-lobby")).toBeVisible();
  for (const id of versionIds) expect(await screen.evaluate(async (versionId) => (await fetch(`/api/games/${versionId}/bundle.js`)).status, id)).toBe(404);
});

test("a file over the site's size limit is refused before it is sent, quoting the limit from the site", async ({ context, signedIn }) => {
  await context.addCookies(signedIn.cookies);
  const page = context.pages()[0] ?? (await context.newPage());
  const { limits } = (await (await page.request.get(`${APP}/api/config`)).json()) as { limits: { maxSourceBytes: number } };
  await page.goto(`${APP}/my/games`);
  await expect(page.getByRole("heading", { name: "My Games" })).toBeVisible();
  await page.getByLabel("Choose a .ts file").setInputFiles({ name: "big.ts", mimeType: "text/plain", buffer: Buffer.alloc(limits.maxSourceBytes + 1, "x") });
  await expect(page.getByRole("alert")).toHaveText(`That file is ${limits.maxSourceBytes / 1024 + 1} KB; a Game's code may be at most ${limits.maxSourceBytes / 1024} KB.`);
});

test("each Version's code can be downloaded, a Version is compared with the one before it, and an older Version can be published again", async ({ context, signedIn }) => {
  await context.addCookies(signedIn.cookies);
  const page = context.pages()[0] ?? (await context.newPage());
  await page.goto(`${APP}/my/games`);
  await uploadGame(page, BEST_WORD);
  await settles(page, 1, "Ready");
  await uploadVersion(page, NEWER, 2);
  await settles(page, 2, "Ready");

  // Version 1 has nothing before it to compare with.
  await expect(versionLine(page, 1).getByRole("button", { name: "See what changed" })).toHaveCount(0);
  await versionLine(page, 2).getByRole("button", { name: "See what changed" }).click();
  const changes = page.getByRole("region", { name: "What changed from Version 1 to Version 2" });
  await expect(changes).toContainText("From Version 1: 1 line added, 1 removed.");
  const removed = changes.locator('[data-kind="removed"]');
  const added = changes.locator('[data-kind="added"]');
  await expect(removed).toHaveCount(1);
  await expect(removed).toContainText("Removed");
  await expect(removed).toContainText('"Write your best word"');
  await expect(added).toHaveCount(1);
  await expect(added).toContainText("Added");
  await expect(added).toContainText('"Write your best word, newer"');
  await expect(changes).toContainText("unchanged lines");

  // Download the code: exactly what was uploaded.
  const downloading = page.waitForEvent("download");
  await versionLine(page, 1).getByRole("link", { name: "Download the code" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("version-1.ts");
  const { readFile } = await import("node:fs/promises");
  expect(await readFile((await download.path()) ?? "", "utf8")).toBe(BEST_WORD);

  // Going back: publish Version 2, then Version 1 again.
  await versionLine(page, 2).getByRole("button", { name: "Publish" }).click();
  await expect(versionLine(page, 2)).toContainText("Published");
  await versionLine(page, 1).getByRole("button", { name: "Publish" }).click();
  await expect(versionLine(page, 1)).toContainText("Published");
  await expect(versionLine(page, 2)).not.toContainText("Published");
});
