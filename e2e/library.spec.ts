// The Library on the real site, in each browser: a Creator publishes two Games, and a stranger,
// signed out, finds them by searching, filters and sorts them, opens one's page and hosts it from
// there; and a signed-in member gives a Game their Vote and takes it back. One database serves the whole run, so every check is scoped to this test's own Games.
import type { BrowserContext, Page } from "@playwright/test";
import { BEST_WORD, settles, uploadGame, versionLine } from "./creator-helpers.js";
import { expect, test } from "./fixtures.js";
import { APP } from "./origins.js";
import { joinPhone, PHONE, type Another } from "./site-helpers.js";

/** Best Word under another title and Player count: a Game of this test's own. */
function bestWordAs(title: string, players: { min: number; max: number }): string {
  return BEST_WORD.replace('title: "Best Word"', `title: ${JSON.stringify(title)}`).replace("players: { min: 3, max: 8 }", `players: { min: ${players.min}, max: ${players.max} }`);
}

/** From My Games: uploads a Game, waits for its check, gives it a description and publishes it. Returns its Game id. */
async function publishGame(page: Page, source: string, description: string): Promise<string> {
  await page.goto(`${APP}/my/games`);
  await uploadGame(page, source);
  await settles(page, 1, "Ready");
  await page.getByLabel("Description").fill(description);
  await page.getByRole("button", { name: "Save the description" }).click();
  await expect(page.getByRole("button", { name: "Save the description" })).toBeDisabled();
  await versionLine(page, 1).getByRole("button", { name: "Publish" }).click();
  await expect(versionLine(page, 1)).toContainText("Published");
  return decodeURIComponent(new URL(page.url()).pathname.split("/").at(-1) ?? "");
}

/** The titles of the cards the Library shows now, in order. */
const cardTitles = (page: Page) => page.locator(".library-card h2");

async function hostWithPhones(screen: Page, another: Another, title: string): Promise<void> {
  const code = (await screen.getByLabel("Room Code").textContent())?.trim() ?? "";
  for (const name of ["Ada", "Ben", "Cy"]) await joinPhone(another, code, name);
  await screen.getByRole("region", { name: "Chosen" }).getByRole("button", { name: `Start ${title}` }).click();
  await expect(screen.locator(".screen-match .kit-view")).toBeVisible();
}

/** A word no other test has used: one database serves the whole run, and the account is shared. */
const freshTag = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Whether the page is wider than the window: something that doesn't wrap. */
const scrollsSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

test("a stranger searches the Library, filters and sorts it, opens a Game's page and hosts it from there", async ({ context, another, signedIn }) => {
  const { name } = signedIn;
  const tag = freshTag();
  await context.addCookies(signedIn.cookies);
  const creator = context.pages()[0] ?? (await context.newPage());
  // Aster first, so Zinnia is the newer.
  const asterId = await publishGame(creator, bestWordAs(`Aster ${tag}`, { min: 3, max: 4 }), `A small garden game, ${tag}.`);
  const zinniaId = await publishGame(creator, bestWordAs(`Zinnia ${tag}`, { min: 3, max: 8 }), `A bigger garden game, ${tag}.`);
  // The Creator's page links to the Game's public page.
  await expect(creator.getByRole("link", { name: "Its page in the Library" })).toHaveAttribute("href", `/library/${zinniaId}`);

  const stranger: BrowserContext = await another("stranger");
  await stranger.clearCookies();
  const page = await stranger.newPage();
  await page.goto(`${APP}/`);
  await page.getByRole("link", { name: "Browse the Library" }).click();
  await expect(page.getByRole("heading", { name: "The Library", exact: true })).toBeVisible();
  // It says how many Games it has.
  await expect(page.getByRole("status")).toHaveText(/^\d+ Games$/);
  const total = Number.parseInt((await page.getByRole("status").textContent()) ?? "", 10);
  // The Official games are there for everyone.
  await expect(page.getByRole("listitem", { name: "Allotments", exact: true })).toContainText("Official");

  // Search finds both by a word in their descriptions, and only them.
  await page.getByLabel("Search").fill(`garden ${tag}`);
  await expect(cardTitles(page)).toHaveText([`Aster ${tag}`, `Zinnia ${tag}`]);
  await expect(page.getByRole("status")).toHaveText(`2 of ${total} Games match`);
  await expect(page.getByRole("listitem", { name: `Zinnia ${tag}` })).toContainText(`3 to 8 players`);
  await expect(page.getByRole("listitem", { name: `Zinnia ${tag}` })).toContainText(`by ${name}`);
  await expect(page.getByRole("listitem", { name: `Zinnia ${tag}` })).toContainText("Not played yet");

  // The Library opens sorted by most Votes; neither has one, nor a play, so they go by title.
  await expect(page.getByRole("radio", { name: "Most Votes" })).toBeChecked();
  await expect(page.getByRole("listitem", { name: `Zinnia ${tag}` })).toContainText("0 Votes");
  // Sorting: newest puts Zinnia first; A–Z puts it back; most played (both unplayed) goes by title.
  const sortBy = (order: string) => page.getByRole("radiogroup", { name: "Sort by" }).getByRole("radio", { name: order }).click();
  await sortBy("Newest");
  await expect(page.getByRole("radio", { name: "Newest" })).toBeChecked();
  await expect(cardTitles(page)).toHaveText([`Zinnia ${tag}`, `Aster ${tag}`]);
  await sortBy("Most played");
  await expect(cardTitles(page)).toHaveText([`Aster ${tag}`, `Zinnia ${tag}`]);
  await sortBy("A–Z");
  await expect(cardTitles(page)).toHaveText([`Aster ${tag}`, `Zinnia ${tag}`]);
  await sortBy("Most Votes");
  await expect(cardTitles(page)).toHaveText([`Aster ${tag}`, `Zinnia ${tag}`]);

  // Six people: Aster takes at most 4.
  await page.getByLabel("How many of you are there?").selectOption("6");
  await expect(cardTitles(page)).toHaveText([`Zinnia ${tag}`]);
  await page.getByLabel("How many of you are there?").selectOption("4");
  await expect(cardTitles(page)).toHaveText([`Aster ${tag}`, `Zinnia ${tag}`]);

  // A search that finds nothing says so, and offers the whole Library back.
  await page.getByLabel("Search").fill(`nothing-is-called-${tag}`);
  await expect(page.getByRole("status")).toHaveText("No Game matches");
  await expect(cardTitles(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Show the whole Library" }).click();
  await expect(page.getByRole("status")).toHaveText(`${total} Games`);
  await expect(page.getByLabel("How many of you are there?")).toHaveValue("");
  await page.getByLabel("Search").fill(`garden ${tag}`);

  // A Game's page, by its Game id.
  await page.getByRole("link", { name: `Zinnia ${tag}` }).click();
  await expect(page).toHaveURL(`${APP}/library/${zinniaId}`);
  await expect(page.getByRole("heading", { name: `Zinnia ${tag}` })).toBeVisible();
  await expect(page.getByText(`A bigger garden game, ${tag}.`)).toBeVisible();
  await expect(page.getByText(`Uploaded by ${name}`)).toBeVisible();
  await expect(page.getByText("3 to 8 players")).toBeVisible();
  await expect(page.getByText("Not played yet")).toBeVisible();
  // Its Votes; signed out, the way to Vote is to sign in, and it comes back to this page.
  await expect(page.getByText("0 Votes")).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in to Vote" })).toHaveAttribute("href", `/sign-in?next=${encodeURIComponent(`/library/${zinniaId}`)}`);
  // Its Creator sees no button: nobody Votes for their own Game.
  await creator.goto(`${APP}/library/${zinniaId}`);
  await expect(creator.getByText("This is your Game, so you can't Vote for it.")).toBeVisible();
  await expect(creator.getByRole("button", { name: /Vote/ })).toHaveCount(0);

  // The Creator's name leads to their Profile, which lists their published Games, and back.
  await page.getByRole("link", { name, exact: true }).click();
  await expect(page).toHaveURL(`${APP}/profile/${encodeURIComponent(name)}`);
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Published Games" })).toBeVisible();
  await expect(page.getByRole("listitem", { name: `Aster ${tag}` })).toContainText("3 to 4 players");
  await expect(page.getByRole("link", { name: "Edit name and description" })).toHaveCount(0);
  await page.getByRole("link", { name: `Zinnia ${tag}` }).click();
  await expect(page).toHaveURL(`${APP}/library/${zinniaId}`);

  // Host this Game: a Screen with a Room, offering it to anyone (not as a Creator's private try).
  await page.clock.install();
  await page.getByRole("link", { name: "Host this Game" }).click();
  await expect(page.getByRole("region", { name: "Chosen" })).toContainText(`Zinnia ${tag}`);
  await expect(page.getByRole("region", { name: "Trying out" })).toHaveCount(0);
  await hostWithPhones(page, another, `Zinnia ${tag}`);
  expect(asterId).not.toBe(zinniaId);
});

test("an Official game's page, and hosting it from there", async ({ context, another }) => {
  const page = context.pages()[0] ?? (await context.newPage());
  await page.goto(`${APP}/library/sum-it-up`);
  await expect(page.getByRole("heading", { name: "Sum It Up" })).toBeVisible();
  await expect(page.getByText("An Official game, made by BoilerGames")).toBeVisible();
  await expect(page.getByText(/everyone sums it up in one word/)).toBeVisible();
  // Reporting it is an email whose subject names the Game, with the address readable beside the link.
  const report = page.locator(".library-game-report");
  const address = new URL((await report.getByRole("link", { name: "Report a problem with this Game" }).getAttribute("href")) ?? "");
  expect(address.protocol).toBe("mailto:");
  expect(address.pathname).toBe("hello@boilergames.party");
  expect(address.searchParams.get("subject")).toBe("A problem with the Game Sum It Up");
  await expect(report.getByText("hello@boilergames.party", { exact: true })).toBeVisible();
  await page.clock.install();
  await page.getByRole("link", { name: "Host this Game" }).click();
  // The Lobby says what the chosen Game is, in the Library's words.
  await expect(page.getByRole("region", { name: "Chosen" })).toContainText(/everyone sums it up in one word/);
  await hostWithPhones(page, another, "Sum It Up");
});

test("a signed-in member gives a Game their Vote, still has it after a reload, and takes it back", async ({ context, signedIn }) => {
  // An Official game: the shared account can't Vote for a Game of its own. One database serves the
  // whole run and other browsers Vote for the same Game, so its count isn't checked here (the
  // server's own tests do that): only this account's own Vote.
  await context.addCookies(signedIn.cookies);
  const page = context.pages()[0] ?? (await context.newPage());
  await page.goto(`${APP}/library/allotments`);
  const give = page.getByRole("button", { name: "Give it your Vote" });
  const takeBack = page.getByRole("button", { name: "Take back your Vote" });
  // A run that stopped half way may have left the Vote given.
  await expect(give.or(takeBack)).toBeVisible();
  if (await takeBack.isVisible()) await takeBack.click();
  await expect(page.getByText("One Vote for each Game. You can take it back.")).toBeVisible();

  await give.click();
  await expect(takeBack).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("You voted for this Game.")).toBeVisible();
  await expect(page.getByText(/^[\d,]+ Votes?$/)).toBeVisible();
  await page.reload();
  await expect(takeBack).toBeVisible();

  await takeBack.click();
  await expect(give).toHaveAttribute("aria-pressed", "false");
  await page.reload();
  await expect(give).toBeVisible();
});

/** Best Word's own Look, as its source writes it. */
const BEST_WORD_LOOK = 'look: { colors: { background: "#14213d", accent: "#fca311" }, font: "poster", corners: "round" },';

/**
 * How a Game's page is drawn: the colours and typeface of its Look's area, and the least contrast of
 * any words in it against what they are drawn on (WCAG's ratio, 1 to 21), measured from what the
 * browser actually painted. The site's bar and foot are reported too: they must not be in the area.
 */
function drawn(page: Page) {
  return page.evaluate(() => {
    const channels = (colour: string) => (colour.match(/[\d.]+/g) ?? []).map(Number);
    const luminance = (colour: string) => {
      const [r = 0, g = 0, b = 0] = channels(colour).map((channel) => (channel / 255 <= 0.04045 ? channel / 255 / 12.92 : ((channel / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a: string, b: string) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);
    const painted = (colour: string) => channels(colour).length === 3 || channels(colour)[3] !== 0;
    const behind = (element: Element): string => {
      for (let at: Element | null = element; at !== null; at = at.parentElement) {
        const colour = getComputedStyle(at).backgroundColor;
        if (painted(colour)) return colour;
      }
      return "rgb(255, 255, 255)";
    };
    const area = document.querySelector(".library-game-look");
    if (area === null) throw new Error("the page has no area in the Game's Look");
    const withWords = [...area.querySelectorAll("*")].filter((element) => [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== ""));
    const style = getComputedStyle(area);
    const colourOf = (selector: string) => getComputedStyle(document.querySelector(selector) ?? document.body).color;
    return {
      background: style.backgroundColor,
      text: style.color,
      font: style.fontFamily,
      pieces: withWords.length,
      leastContrast: Math.min(...withWords.map((element) => contrast(getComputedStyle(element).color, behind(element)))),
      opacity: Math.min(...withWords.map((element) => Number(getComputedStyle(element).opacity))),
      siteInside: area.querySelector(".site-nav, .site-foot") !== null || area.closest(".site-nav, .site-foot") !== null,
      site: `${colourOf(".site-nav a")} ${colourOf(".site-foot")} ${getComputedStyle(document.body).backgroundColor}`,
    };
  });
}

test("each Game's page is drawn in its own Look and can be read, and the site's bar and foot stay the site's", async ({ context, signedIn }) => {
  const tag = freshTag();
  await context.addCookies(signedIn.cookies);
  const page = context.pages()[0] ?? (await context.newPage());
  expect(BEST_WORD).toContain(BEST_WORD_LOOK);
  // One Game with no Look at all, and one whose Look is only a background colour, a mid-bright blue
  // on which the default accent can't be seen.
  const plainId = await publishGame(page, bestWordAs(`Plain ${tag}`, { min: 3, max: 8 }).replace(BEST_WORD_LOOK, ""), `No Look, ${tag}.`);
  const blueId = await publishGame(page, bestWordAs(`Blue ${tag}`, { min: 3, max: 8 }).replace(BEST_WORD_LOOK, 'look: { colors: { background: "#3a86ff" } },'), `Only a background, ${tag}.`);

  const pages = new Map<string, Awaited<ReturnType<typeof drawn>>>();
  for (const id of ["sum-it-up", "scribble-pick", "allotments", plainId, blueId]) {
    await page.goto(`${APP}/library/${id}`);
    await expect(page.getByRole("link", { name: "Host this Game" })).toBeVisible();
    const shown = await drawn(page);
    pages.set(id, shown);
    // The title, the link back, the button, who made it and the facts are all in the Look.
    expect(shown.pieces, id).toBeGreaterThanOrEqual(6);
    // What the Playtest demands of a Look's text: 4.5 to 1, and nothing dimmed below it.
    expect(shown.leastContrast, id).toBeGreaterThanOrEqual(4.5);
    expect(shown.opacity, id).toBe(1);
    expect(shown.siteInside, id).toBe(false);
  }
  const of = (id: string) => pages.get(id)!;
  // Each in its Game's own colours and typeface.
  expect(of("sum-it-up").background).toBe("rgb(255, 243, 176)");
  expect(of("sum-it-up").text).toBe("rgb(51, 92, 103)");
  expect(of("scribble-pick").background).toBe("rgb(29, 26, 47)");
  expect(of("scribble-pick").text).toBe("rgb(255, 255, 255)");
  expect(of("sum-it-up").font).toContain("Anton");
  expect(of("scribble-pick").font).toContain("Patrick Hand");
  expect(new Set([...pages.values()].map((shown) => shown.background)).size).toBe(pages.size);
  // No Look: the default. Only a background: that colour, and black words, which can be read on it.
  expect(of(plainId)).toMatchObject({ background: "rgb(244, 244, 241)", text: "rgb(0, 0, 0)" });
  expect(of(blueId)).toMatchObject({ background: "rgb(58, 134, 255)", text: "rgb(0, 0, 0)" });
  // The site's own bar, foot and ground are the same on every Game's page.
  expect(new Set([...pages.values()].map((shown) => shown.site)).size).toBe(1);
});

test("a Game nobody can see has no page: the same answer as one that never existed", async ({ context }) => {
  const page = context.pages()[0] ?? (await context.newPage());
  for (const id of ["no-such-game", "x".repeat(22)]) {
    await page.goto(`${APP}/library/${id}`);
    await expect(page.getByRole("alert")).toHaveText("There's no such Game in the Library. It may have been unpublished.");
  }
});

test("at phone width, a long title and a description with no spaces wrap instead of widening the page, and a note under Host this Game says to host from the laptop", async ({ context, another, signedIn }) => {
  const tag = freshTag();
  await context.addCookies(signedIn.cookies);
  const creator = context.pages()[0] ?? (await context.newPage());
  const title = `W${tag}${"W".repeat(60)}`.slice(0, 60);
  const id = await publishGame(creator, bestWordAs(title, { min: 3, max: 8 }), `${tag}${"m".repeat(280)}`);

  const phone = await (await another("narrow", PHONE)).newPage();
  await phone.goto(`${APP}/library`);
  await phone.getByLabel("Search").fill(tag);
  await expect(cardTitles(phone)).toHaveText([title]);
  expect(await scrollsSideways(phone)).toBe(false);
  await phone.goto(`${APP}/library/${id}`);
  await expect(phone.getByRole("heading", { name: title })).toBeVisible();
  await expect(phone.getByRole("link", { name: "Host this Game" })).toBeInViewport();
  expect(await scrollsSideways(phone)).toBe(false);

  // A phone is told to host from the laptop, just under the button, in the Game's Look's text colour.
  const note = phone.getByText(HOST_NOTE);
  await expect(note).toBeInViewport();
  const button = await phone.getByRole("link", { name: "Host this Game" }).boundingBox();
  const noteBox = await note.boundingBox();
  expect(noteBox!.y).toBeGreaterThan(button!.y + button!.height);
  expect(noteBox!.y - (button!.y + button!.height)).toBeLessThan(40);
  expect(await note.evaluate((element) => getComputedStyle(element).color)).toBe(await phone.locator(".library-game-look").evaluate((element) => getComputedStyle(element).color));
  // On a laptop the page is as it was: the note is there for a phone only.
  await creator.goto(`${APP}/library/${id}`);
  await expect(creator.getByRole("link", { name: "Host this Game" })).toBeVisible();
  await expect(creator.getByText(HOST_NOTE)).toBeHidden();
});

/** What a phone is told on a Game's page, in the home page's words. */
const HOST_NOTE = "Do this on the laptop that is plugged into the TV, not on a phone.";
