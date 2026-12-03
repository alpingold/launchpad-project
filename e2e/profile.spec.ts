// A Creator's Profile on the real site, in each browser: they write its description on their
// account's page, see the Profile as its owner, and a stranger, signed out, sees the same page
// without the edit button and without the email. (A Profile's Games, and the way to it from a
// Game's "made by" line, are in library.spec.ts.)
import type { Page } from "@playwright/test";
import { signInFromMyGames, someone } from "./creator-helpers.js";
import { expect, test } from "./fixtures.js";
import { APP } from "./origins.js";
import { PHONE } from "./site-helpers.js";

test("a Creator writes their Profile's description, sees their own Profile with the edit button, and a stranger sees it without", async ({ context, another }, info) => {
  const { email, name } = someone(info.project.name);
  const page = context.pages()[0] ?? (await context.newPage());
  await signInFromMyGames(page, email, name);

  // The name at the top of a page leads to the account's page, which holds the name and the description.
  await page.getByRole("link", { name, exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
  await expect(page.getByLabel("Display name")).toHaveValue(name);

  // A blocked word is refused, and the refusal says which.
  const description = page.getByLabel("Profile description");
  await description.fill("I make Games, you twat.");
  await page.getByRole("button", { name: "Save description" }).click();
  await expect(page.getByRole("alert")).toHaveText(`Your Profile's description has a word the site doesn't allow: "twat". Change it and try again.`);

  const written = `I make Games about arguing over nothing. <b>${name}</b> https://example.com`;
  await description.fill(written);
  await page.getByRole("button", { name: "Save description" }).click();
  await expect(page.getByRole("status")).toHaveText("Your description is saved.");
  await expect(page.getByRole("alert")).toHaveCount(0);

  // Their own Profile: the label says so, and the button leads back to the account's page.
  await page.getByRole("link", { name: "See your Profile" }).click();
  await expect(page).toHaveURL(`${APP}/profile/${encodeURIComponent(name)}`);
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  await expect(page.getByText("Creator, and this is you")).toBeVisible();
  // Written as text: its tags are shown, and its address is not a link.
  await expect(page.getByText(written)).toBeVisible();
  await expect(page.locator(".profile-description a")).toHaveCount(0);
  await expect(page.getByText(`${name} hasn't published a Game yet.`)).toBeVisible();
  await expect(page.getByRole("link", { name: "Edit name and description" })).toHaveAttribute("href", "/account");

  // A stranger, signed out, on a phone: the same page, no edit button, no email, and nothing runs off the side.
  const strangers = await another("stranger", PHONE);
  await strangers.clearCookies();
  const stranger = await strangers.newPage();
  await stranger.goto(`${APP}/profile/${encodeURIComponent(name)}`);
  await expect(stranger.getByRole("heading", { name, exact: true })).toBeVisible();
  await expect(stranger.getByText(written)).toBeVisible();
  await expect(stranger.getByText("this is you")).toHaveCount(0);
  await expect(stranger.getByRole("link", { name: "Edit name and description" })).toHaveCount(0);
  expect(await stranger.content()).not.toContain(email);
  expect(await stranger.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);

  // A name nobody has is a page that says so.
  await stranger.goto(`${APP}/profile/nobody-is-called-${encodeURIComponent(name)}`);
  await expect(stranger.getByRole("alert")).toContainText("There's no such Profile.");
});

/**
 * How many rows the top bar's parts sit in: a part starts a new row when it is wholly below the row
 * before it. Only what can be seen counts.
 */
async function barRows(page: Page): Promise<number> {
  return page.locator(".site-nav").evaluate((bar) => {
    const boxes = [...bar.querySelectorAll("a, button")]
      .map((part) => part.getBoundingClientRect())
      .filter((box) => box.width > 0 && box.height > 0)
      .sort((a, b) => a.top - b.top);
    let rows = 0;
    let bottom = -Infinity;
    for (const box of boxes) {
      if (box.top >= bottom - 1) {
        rows += 1;
        bottom = box.bottom;
      } else bottom = Math.max(bottom, box.bottom);
    }
    return rows;
  });
}

test("on a phone, a signed-in member's top bar takes two rows and still leads everywhere, a Profile's Avatar sits above the name, and signing out is on the account's page", async ({ another }, info) => {
  const { email, name } = someone(info.project.name);
  // The longest a display name may be: 30 characters.
  const long = `${name} Wwwwwwwwwwwwwwwwwwwwwwwwwwwwww`.slice(0, 30);
  const page = await (await another("phone", PHONE)).newPage();
  await signInFromMyGames(page, email, long);

  const bar = page.locator(".site-nav");
  const nameLink = bar.getByRole("link", { name: long, exact: true });
  for (const address of ["/", "/library", "/my/games", "/account", `/profile/${encodeURIComponent(long)}`]) {
    await page.goto(`${APP}${address}`);
    await expect(nameLink).toBeVisible();
    expect(await barRows(page), `the top bar's rows on ${address}`).toBeLessThanOrEqual(2);
    // My Games stays on one line beside the longest name: as tall as the Library's link.
    const library = (await bar.getByRole("link", { name: "Library" }).boundingBox())!;
    expect((await bar.getByRole("link", { name: "My Games" }).boundingBox())!.height).toBeLessThanOrEqual(library.height + 1);
    // "Signed in as" and Sign out are for a laptop: on a phone, signing out is on the account's page.
    await expect(bar.getByText("Signed in as")).toBeHidden();
    await expect(bar.getByRole("button", { name: "Sign out" })).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), `sideways scrolling on ${address}`).toBe(false);
  }

  // The name is drawn as a link.
  expect(await nameLink.evaluate((link) => getComputedStyle(link.querySelector("strong") ?? link).textDecorationLine)).toContain("underline");

  // A Profile on a phone: the Avatar above the name, which has the page's whole width.
  const avatar = (await page.locator(".profile-avatar").boundingBox())!;
  const heading = (await page.getByRole("heading", { name: long, exact: true }).boundingBox())!;
  expect(heading.y).toBeGreaterThanOrEqual(avatar.y + avatar.height);

  // The bar still reaches the Library, My Games and the account.
  await bar.getByRole("link", { name: "Library" }).click();
  await expect(page.getByRole("heading", { name: "The Library" })).toBeVisible();
  await bar.getByRole("link", { name: "My Games" }).click();
  await expect(page.getByRole("heading", { name: "My Games" })).toBeVisible();
  await nameLink.click();
  await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();

  // Signing out, from the account's page.
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(`${APP}/`);
  await expect(bar.getByRole("link", { name: "Sign in" })).toBeVisible();
});
