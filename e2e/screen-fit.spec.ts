// The Screen's View, fitted to the display by the site: at 1280x720 and 1920x1080, with the most Players
// and the longest names, nothing in any phase of the three Games reaches outside the visible area. The
// Lobby before them fits too, a full Room of the longest names showing every name whole.
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.js";
import { actOnce, fitReport, joinPhone, LONG_NAMES, lobbyReport, openScreen, scribble, SIXTEEN_LONG_NAMES, startGame } from "./site-helpers.js";

/** At each size, the smallest text allowed, in real pixels: the busiest View (Scribble Pick's reveal) measured 14.4 to 16 at 720p and 22 to 24.4 at 1080p across the three browsers when this was written. */
const SIZES = [
  { name: "720p", width: 1280, height: 720, smallestTextPx: 14 },
  { name: "1080p", width: 1920, height: 1080, smallestTextPx: 21 },
] as const;

/** The longest descriptions a Game can have (300 characters, server/src/games.ts): one of long words, one of many short lines. */
const LONGEST_DESCRIPTIONS = ["Everyone writes one extraordinarily wordy answer, then votes for the best. ".repeat(5).slice(0, 300), Array.from({ length: 60 }, (_, i) => `Ln ${i}`).join("\n").slice(0, 300)];

test("the Screen's Lobby fits the window at 720p and 1080p with 16 Players of the longest names, every name whole, and the longest description chosen", async ({ context, another }) => {
  test.setTimeout(180_000);
  // A Library of a dozen Games, whatever the tests before this one published: the list scrolls in its place.
  await context.route("**/api/library", async (route) => {
    const listing = (await (await route.fetch()).json()) as { id: string; title: string }[];
    const dozen = Array.from({ length: 12 }, (_, i) => listing.map((game) => ({ ...game, id: `${game.id}-${i}`, title: `${game.title} ${i}` }))).flat().slice(0, 12);
    await route.fulfill({ json: dozen.map((game, i) => ({ ...game, description: LONGEST_DESCRIPTIONS[i % 2] })) });
  });
  const { screen, code } = await openScreen(context);
  for (const name of SIXTEEN_LONG_NAMES) await joinPhone(another, code, name);
  await expect(screen.locator(".screen-seat")).toHaveCount(16);
  // The way home sits with the Lobby's foot.
  await expect(screen.locator(".screen-lobby .site-foot").getByRole("link", { name: "Home", exact: true })).toHaveAttribute("href", "/");
  // The second "Alexandria Jones" is told apart by the server.
  const expected = [...SIXTEEN_LONG_NAMES.slice(0, 7), "Alexandria Jones (2)", ...SIXTEEN_LONG_NAMES.slice(8)];
  for (const [chosen, game] of (await screen.locator(".screen-game").all()).slice(0, 2).entries()) {
    await game.click();
    await expect(screen.locator(".screen-chosen-about")).toBeVisible();
    for (const size of SIZES) {
      const at = `${size.name}, with description ${chosen + 1} chosen`;
      await screen.setViewportSize({ width: size.width, height: size.height });
      const report = await lobbyReport(screen);
      expect(report.cutNames, `names cut at ${at}`).toEqual([]);
      expect(report.wholeNames, `whole names at ${at}`).toEqual(expected);
      expect(report.outside, `outside the window at ${at}`).toEqual([]);
      expect(report.scrolls, `the Lobby scrolls at ${at}`).toBe(false);
      expect(report.smallestTextPx, `the smallest text in the Lobby at ${at}`).toBeGreaterThanOrEqual(size.smallestTextPx);
    }
  }
  // The remove buttons still work, each named for its Player: the duplicate goes, the first stays.
  await screen.getByRole("button", { name: "Remove Alexandria Jones (2)", exact: true }).click();
  await expect(screen.locator(".screen-seat")).toHaveCount(15);
  await expect(screen.locator(".screen-seat .seat-strip", { hasText: /^Alexandria Jones$/ })).toHaveCount(1);
  await expect(screen.getByText("Alexandria Jones (2)")).toHaveCount(0);
});

test("the Screen's View fits the window at 720p and 1080p, with 8 Players and the longest names, in every phase", async ({ context, another }) => {
  // Fresh profiles only (playwright.config.ts): a layout doesn't depend on what a profile has stored.
  test.setTimeout(240_000);
  const { screen, code } = await openScreen(context);
  const phones: Page[] = [];
  for (const name of LONG_NAMES) phones.push(await joinPhone(another, code, name));

  const smallest: Record<string, Record<string, number>> = {};
  const pictures: Record<string, Record<string, string>> = {};
  /** `pictureShare`: the least part of the height the View's drawing or picture must keep. */
  const fits = async (phase: string, pictureShare = 0) => {
    smallest[phase] = {};
    pictures[phase] = {};
    for (const size of SIZES) {
      await screen.setViewportSize({ width: size.width, height: size.height });
      const report = await fitReport(screen);
      expect(report.outside, `${phase} at ${size.name} (scale ${report.scale})`).toEqual([]);
      expect(report.smallestTextPx, `the smallest text in ${phase} at ${size.name}`).toBeGreaterThanOrEqual(size.smallestTextPx);
      smallest[phase]![size.name] = report.smallestTextPx;
      if (report.pictureHeightPx > 0) pictures[phase]![size.name] = `${report.pictureHeightPx} of ${report.spaceHeightPx} px`;
      expect(report.pictureHeightPx, `the drawing in ${phase} at ${size.name}`).toBeGreaterThanOrEqual(report.spaceHeightPx * pictureShare);
    }
  };

  // Sum It Up: writing, voting (seven 24-letter words each), the round's results.
  await startGame(screen, "Sum It Up");
  await expect(screen.getByText("Sum it up in one word")).toBeVisible();
  // During a Match the band is as it was: no way home beside Stop.
  await expect(screen.getByRole("link", { name: "Home", exact: true })).toHaveCount(0);
  await fits("Sum It Up, writing");
  for (const [i, phone] of phones.entries()) {
    await phone.locator(".kit-text-input input").fill(`${"abcdefgh"[i]}extraordinarilywordyxyz`.slice(0, 24));
    await phone.locator(".kit-text-input button").click();
  }
  await expect(screen.getByText("Vote for the best word")).toBeVisible();
  await fits("Sum It Up, voting");
  for (const phone of phones) await actOnce(phone);
  await expect(screen.getByText("Votes so far")).toBeVisible();
  await fits("Sum It Up, results");
  await screen.getByRole("button", { name: "Stop" }).click();

  // Scribble Pick: drawing, picking, the reveal.
  await startGame(screen, "Scribble Pick");
  await expect(screen.getByText("Draw your secret word")).toBeVisible();
  await fits("Scribble Pick, drawing");
  // Every pen's swatch on a phone has a ring in the Look's text colour, so a pen the colour of the surface still shows.
  const rings = await phones[0]!.evaluate(() => {
    const text = getComputedStyle(document.querySelector(".kit-view")!).color;
    return { text, rings: [...document.querySelectorAll(".kit-pad-pens [role=radio]")].map((pen) => getComputedStyle(pen).boxShadow) };
  });
  expect(rings.rings.length).toBeGreaterThan(1);
  for (const ring of rings.rings) {
    expect(ring, "a swatch's ring").toContain("inset");
    expect(ring.match(/rgba?\([^)]*\)/)?.[0], "a swatch's ring colour").toBe(rings.text);
  }
  for (const phone of phones) {
    await scribble(phone);
    await phone.getByRole("button", { name: "Send" }).click();
  }
  await expect(screen.getByText("What is it? Pick on your phone.")).toBeVisible();
  // The drawing everyone is looking at: the lists give up their place before it shrinks.
  await fits("Scribble Pick, picking", 0.55);
  for (const phone of phones) await actOnce(phone);
  await expect(screen.getByText(/^It was "/)).toBeVisible();
  await fits("Scribble Pick, reveal");
  await screen.getByRole("button", { name: "Stop" }).click();

  // Allotments holds 6: two leave first. A dozen turns in.
  for (const phone of phones.slice(6)) await phone.getByRole("button", { name: "Leave the Room" }).click();
  await startGame(screen, "Allotments");
  await expect(screen.getByText(/is choosing a plot/)).toBeVisible();
  for (let turn = 0; turn < 12; turn++) {
    for (const phone of phones.slice(0, 6)) if (await actOnce(phone)) break;
    await screen.waitForTimeout(100);
  }
  await fits("Allotments, a dozen turns in");

  console.log(`Drawing or picture height on the Screen:\n${Object.entries(pictures).filter(([, s]) => Object.keys(s).length > 0).map(([phase, sizes]) => `  ${phase}: ${Object.entries(sizes).map(([s, h]) => `${h} at ${s}`).join(", ")}`).join("\n")}`);
  console.log(`Smallest text on the Screen, in real pixels:\n${Object.entries(smallest).map(([phase, sizes]) => `  ${phase}: ${Object.entries(sizes).map(([s, px]) => `${px} px at ${s}`).join(", ")}`).join("\n")}`);
});
