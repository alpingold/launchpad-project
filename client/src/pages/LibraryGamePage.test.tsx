// A Game's page: its Votes among its facts, and the Vote button's four states. (A browser test
// gives a Vote and takes it back on the real site.)
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { LibraryEntry } from "../library/library-api.js";
import { GameShown, VoteLine } from "./LibraryGamePage.js";
import { PrivacyPage } from "./PrivacyPage.js";

const GAME: LibraryEntry = { id: "g1", playId: "g1-v1", title: "Signal Lost", players: { min: 2, max: 6 }, description: "", creator: "noodlearm", madeBy: "AI-made", publishedAt: 100, votes: 27, plays: 90 };

/** What the page says, without its tags. */
const words = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const nothing = () => undefined;
const line = (yours: Parameters<typeof VoteLine>[0]["yours"]) => renderToStaticMarkup(<VoteLine gameId="g1" yours={yours} busy={false} onGive={nothing} onTakeBack={nothing} />);

test("a Game's page shows its Votes between its Players and its plays", () => {
  const said = words(renderToStaticMarkup(<GameShown game={GAME} />));
  expect(said).toContain("2 to 6 players 27 Votes About 90 plays");
  expect(words(renderToStaticMarkup(<GameShown game={{ ...GAME, votes: 1 }} />))).toContain("1 Vote About 90 plays");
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
