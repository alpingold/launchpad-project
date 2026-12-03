// A Game's page: it wears the Game's own Look, filled in the way a Match fills it; its Votes are
// among its facts; and the Vote button has four states. (A browser test gives a Vote and takes it
// back on the real site.)
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { LibraryEntry } from "../library/library-api.js";
import { HomePage } from "./HomePage.js";
import { GameShown, VoteLine } from "./LibraryGamePage.js";
import { PrivacyPage } from "./PrivacyPage.js";

const GAME: LibraryEntry = { id: "g1", playId: "g1-v1", title: "Signal Lost", players: { min: 2, max: 6 }, description: "", creator: "noodlearm", creatorAvatar: { head: 2, eyes: 1, mouth: 0, brows: 3, nose: 1, face: 5, background: 2 }, madeBy: "AI-made", publishedAt: 100, votes: 27, plays: 90 };

/** What the page says, without its tags. */
const words = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const nothing = () => undefined;
const line = (yours: Parameters<typeof VoteLine>[0]["yours"]) => renderToStaticMarkup(<VoteLine gameId="g1" yours={yours} busy={false} onGive={nothing} onTakeBack={nothing} />);

test("a Game's page shows its Votes between its Players and its plays", () => {
  const said = words(renderToStaticMarkup(<GameShown game={GAME} />));
  expect(said).toContain("2 to 6 players 27 Votes About 90 plays");
  expect(words(renderToStaticMarkup(<GameShown game={{ ...GAME, votes: 1 }} />))).toContain("1 Vote About 90 plays");
});

test("under Host this Game, a phone is told to host from the laptop plugged into the TV, in the home page's words", () => {
  const html = renderToStaticMarkup(<GameShown game={GAME} />);
  const home = renderToStaticMarkup(<HomePage />);
  const note = "Do this on the laptop that is plugged into the TV, not on a phone.";
  expect(words(home)).toContain(note);
  // On a phone only (a narrow window), straight after the button.
  expect(html).toMatch(new RegExp(`>Host this Game</a></p><p class="site-narrow-only[^"]*">${note}</p>`));
});

test("signed in with no Vote given: a button that gives it", () => {
  const html = line("not-given");
  expect(html).toMatch(/<button [^>]*aria-pressed="false"[^>]*>Give it your Vote<\/button>/);
  expect(words(html)).toContain("One Vote for each Game. You can take it back.");
});

test("Vote given: the button takes it back, and the page says the Vote is given", () => {
  const html = line("given");
  expect(html).toMatch(/<button [^>]*aria-pressed="true"[^>]*>Take back your Vote<\/button>/);
  expect(words(html)).toContain("You voted for this Game.");
});

test("signed out: a link to sign in, which comes back to this Game's page", () => {
  const html = line("signed-out");
  expect(html).toMatch(/<a [^>]*href="\/sign-in\?next=%2Flibrary%2Fg1"[^>]*>Sign in to Vote<\/a>/);
  expect(html).not.toContain("<button");
  expect(words(html)).toContain("Playing needs no account. Voting does.");
});

test("the Creator's own Game: no button, and why", () => {
  const html = line("own");
  expect(html).not.toMatch(/<button|<a /);
  expect(words(html)).toBe("This is your Game, so you can&#x27;t Vote for it.");
});

test("until the site has said where the visitor's Vote stands, no button is drawn", () => {
  expect(line(null)).toBe("");
});

test("the privacy page says what a Vote keeps, who sees it, and that it goes with the account", () => {
  const said = words(renderToStaticMarkup(<PrivacyPage />));
  expect(said).toContain("If you give a Game your Vote, the site keeps that you did: your account and that Game, and nothing else");
  expect(said).toContain("Taking a Vote back deletes it.");
  // Among what deleting the account removes.
  expect(said).toMatch(/That removes, at once, .* their counts of plays and their Votes, the Votes you gave,/);
});

test("while a Vote is on its way, the button can't be pressed again", () => {
  expect(renderToStaticMarkup(<VoteLine gameId="g1" yours="not-given" busy onGive={nothing} onTakeBack={nothing} />)).toMatch(/<button [^>]*disabled=""/);
});

const game = (extra: Partial<LibraryEntry> = {}): LibraryEntry => ({
  id: "signal-lost",
  playId: "signal-lost",
  title: "Signal Lost",
  players: { min: 2, max: 6 },
  description: "Finish the warning before the transmission cuts out.",
  creator: "noodlearm",
  creatorAvatar: { head: 2, eyes: 1, mouth: 0, brows: 3, nose: 1, face: 5, background: 2 },
  madeBy: "AI-made",
  publishedAt: 1,
  votes: 27,
  plays: 90,
  ...extra,
});

/** The Look's area of the page: its opening tag, and everything from there on. */
function lookArea(html: string): { tag: string; rest: string } {
  const found = /<div class="library-game-look"[^>]*>/.exec(html);
  if (found === null) throw new Error("the page has no area in the Game's Look");
  return { tag: found[0], rest: html.slice(found.index) };
}

test("a Game with no Look gets the site's default Look: black words on the light background", () => {
  const { tag } = lookArea(renderToStaticMarkup(<GameShown game={game()} />));
  expect(tag).toContain("--kit-background:#f4f4f1");
  expect(tag).toContain("--kit-surface:#ffffff");
  expect(tag).toContain("--kit-text:#000000");
  expect(tag).toContain("--kit-accent:#1d3f91");
});

test("a Game with only a dark background colour is readable: white words, a dark surface, a bright accent", () => {
  const { tag } = lookArea(renderToStaticMarkup(<GameShown game={game({ look: { colors: { background: "#04252b" } } })} />));
  expect(tag).toContain("--kit-background:#04252b");
  expect(tag).toContain("--kit-text:#ffffff");
  expect(tag).toContain("--kit-surface:#222229");
  expect(tag).toContain("--kit-accent:#ffd166");
});

test("the Look's own colours, typeface and corners are the page's, with words on its accent that can be read", () => {
  const { tag } = lookArea(
    renderToStaticMarkup(<GameShown game={game({ look: { colors: { background: "#fff3b0", text: "#335c67", accent: "#9e2a2b" }, font: "serif", corners: "round" } })} />),
  );
  expect(tag).toContain("--kit-background:#fff3b0");
  expect(tag).toContain("--kit-text:#335c67");
  expect(tag).toContain("--kit-accent:#9e2a2b");
  expect(tag).toContain("--kit-on-accent:#ffffff");
  expect(tag).toContain("Source Serif 4");
  expect(tag).toContain("--kit-radius:22px");
});

test("everything the page says about the Game is inside its Look, the link back included", () => {
  const { rest } = lookArea(renderToStaticMarkup(<GameShown game={game()} />));
  for (const said of ['href="/library"', "Signal Lost", "Host this Game", "Finish the warning", 'AI-made by <a class="site-creator" href="/profile/noodlearm"><svg class="site-avatar"', "</svg>noodlearm</a>", "2 to 6", "About 90", "Report a problem with this Game"]) expect(rest).toContain(said);
});
