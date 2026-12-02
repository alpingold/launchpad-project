// A Profile as the page draws it, with its Creator's Avatar, and the links that lead to one from a
// Game's "made by" line, which carry the Avatar too.
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { LibraryEntry, Profile } from "../library/library-api.js";
import { profileAddress } from "../library/library-api.js";
import { ProfileEditor } from "./AccountPage.js";
import { Shelf } from "./HomePage.js";
import { GameShown } from "./LibraryGamePage.js";
import { LibraryRow } from "./LibraryPage.js";
import { ProfileShown } from "./ProfilePage.js";

/** Wren's Avatar: an Egg head in Chalk on Curtain. `DRAWN` is how any drawing of it is marked. */
const WRENS = { head: 2, eyes: 1, mouth: 0, brows: 3, nose: 1, face: 5, background: 2 };
const DRAWN = 'data-avatar="2-1-0-3-1-5-2"';

const game = (title: string, extra: Partial<LibraryEntry> = {}): LibraryEntry => ({
  id: title.toLowerCase().replace(/\W+/g, "-"),
  playId: title,
  title,
  players: { min: 4, max: 10 },
  description: "",
  creator: "Wren Halloway",
  creatorAvatar: WRENS,
  madeBy: "AI-made",
  publishedAt: 100,
  plays: 230,
  votes: 51,
  ...extra,
});

const WREN: Profile = {
  name: "Wren Halloway",
  description: "I make Games about arguing over nothing. <b>Second-year</b>, see https://example.com",
  avatar: WRENS,
  games: [game("Liar's Lecture", { description: "Give a lecture on a subject you were handed ten seconds ago." }), game("Tiebreaker Tribunal", { madeBy: "Uploaded", plays: 0 })],
};

/** What the page says, without its tags. */
const words = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

test("a Profile shows the Creator's name, their description and each published Game in the Library's row", () => {
  const html = renderToStaticMarkup(<ProfileShown profile={WREN} own={false} />);
  expect(html).toContain("<h1>Wren Halloway</h1>");
  const said = words(html);
  expect(said).toContain("Creator Wren Halloway I make Games about arguing over nothing.");
  expect(said).toContain("Published Games");
  expect(html).toContain('<a href="/library/liar-s-lecture">Liar&#x27;s Lecture</a>');
  expect(said).toContain("Give a lecture on a subject you were handed ten seconds ago.");
  expect(said).toContain("4 to 10 players");
  expect(said).toContain("About 230 plays");
  expect(html).toContain('<a href="/library/tiebreaker-tribunal">Tiebreaker Tribunal</a>');
});

test("the description is written as text: no markup of its own, and an address in it is not a link", () => {
  const html = renderToStaticMarkup(<ProfileShown profile={WREN} own={false} />);
  expect(html).toContain("&lt;b&gt;Second-year&lt;/b&gt;, see https://example.com");
  expect(html).not.toContain('href="https://example.com"');
  expect(html).not.toContain("<img");
});

test("only its owner sees the button to edit the name and description, which leads to their account's page", () => {
  const theirs = renderToStaticMarkup(<ProfileShown profile={WREN} own />);
  expect(theirs).toContain('href="/account">Edit name and description</a>');
  expect(words(theirs)).toContain("Creator, and this is you");

  const anyones = renderToStaticMarkup(<ProfileShown profile={WREN} own={false} />);
  expect(anyones).not.toContain("Edit name and description");
  expect(anyones).not.toContain('href="/account"');
  expect(anyones).not.toContain("this is you");
});

test("a Creator with no published Games and no description still has a page, which says so", () => {
  const html = renderToStaticMarkup(<ProfileShown profile={{ name: "Nobody Yet", description: "", avatar: WRENS, games: [] }} own={false} />);
  expect(html).toContain("<h1>Nobody Yet</h1>");
  expect(words(html)).toContain("Nobody Yet hasn&#x27;t published a Game yet.");
  expect(html).not.toContain("<li");
});

test("a Profile draws its Creator's Avatar beside their name, named for a screen reader; the description still brings no picture of its own", () => {
  const html = renderToStaticMarkup(<ProfileShown profile={WREN} own={false} />);
  expect(html).toMatch(new RegExp(`<div class="profile-avatar"><svg class="site-avatar" viewBox="0 0 64 64" role="img" aria-label="Wren Halloway&#x27;s Avatar" ${DRAWN}>`));
  // Before the name, and drawn in the page itself: nothing is fetched.
  expect(html.indexOf("profile-avatar")).toBeLessThan(html.indexOf("<h1>"));
  expect(html).not.toMatch(/<img|<image/);
});

test("only its owner sees the button to change the Avatar, which leads to the Avatar's editor", () => {
  const theirs = renderToStaticMarkup(<ProfileShown profile={WREN} own />);
  expect(theirs).toContain('href="/account/avatar">Change your Avatar</a>');
  // Before the button to edit the name and description.
  expect(theirs.indexOf("Change your Avatar")).toBeLessThan(theirs.indexOf("Edit name and description"));
  const anyones = renderToStaticMarkup(<ProfileShown profile={WREN} own={false} />);
  expect(anyones).not.toContain("Change your Avatar");
  expect(anyones).not.toContain("/account/avatar");
});

test("a Profile's address is its Creator's name, made safe for an address", () => {
  expect(profileAddress("Wren Halloway")).toBe("/profile/Wren%20Halloway");
  expect(profileAddress("a/b?c#d")).toBe("/profile/a%2Fb%3Fc%23d");
});

test("a Creator's name carries their Avatar and links to their Profile in the Library, on a Game's page and on the home page; an Official game's maker has no Avatar and links nowhere", () => {
  const theirs = game("Liar's Lecture");
  const official = game("Allotments", { creator: null, creatorAvatar: null, madeBy: "Official" });
  // The link holds the Creator's Avatar, hidden from a screen reader (the name says who), then the name.
  const link = new RegExp(`<a class="site-creator" href="/profile/Wren%20Halloway"><svg class="site-avatar" viewBox="0 0 64 64" aria-hidden="true" ${DRAWN}>.*?</svg>Wren Halloway</a>`);

  expect(renderToStaticMarkup(<LibraryRow game={theirs} />)).toMatch(link);
  expect(renderToStaticMarkup(<GameShown game={theirs} />)).toMatch(link);
  expect(renderToStaticMarkup(<Shelf entries={[theirs]} />)).toMatch(link);
  // The words are as they were.
  expect(words(renderToStaticMarkup(<LibraryRow game={theirs} />))).toContain("made by Wren Halloway");
  expect(words(renderToStaticMarkup(<GameShown game={theirs} />))).toContain("AI-made by Wren Halloway");

  for (const html of [renderToStaticMarkup(<LibraryRow game={official} />), renderToStaticMarkup(<GameShown game={official} />), renderToStaticMarkup(<Shelf entries={[official]} />)]) {
    expect(html).not.toContain("/profile/");
    // The site made it: no Creator, so no Avatar.
    expect(html).not.toContain("site-avatar");
  }
  expect(words(renderToStaticMarkup(<LibraryRow game={official} />))).toContain("made by BoilerGames");
  expect(words(renderToStaticMarkup(<GameShown game={official} />))).toContain("An Official game, made by BoilerGames");
});

test("the account's page edits the display name and the Profile's description, shows the Avatar with the way to change it, and leads to the Profile", () => {
  const me = { id: "a", email: "wren@purdue.edu", displayName: "Wren Halloway", description: "I make Games.", avatar: WRENS };
  const html = renderToStaticMarkup(<ProfileEditor me={me} lengths={{ displayNameMin: 2, displayNameMax: 30, profileDescriptionMax: 300 }} onSaved={() => undefined} />);
  expect(html).toMatch(/<input[^>]*minLength="2"[^>]*maxLength="30"[^>]*value="Wren Halloway"/);
  expect(html).toContain("Save name");
  expect(html).toMatch(/<textarea[^>]*maxLength="300"[^>]*>I make Games.<\/textarea>/);
  expect(html).toContain("Save description");
  expect(words(html)).toContain("Plain text. No links, no pictures.");
  expect(html).toContain('href="/profile/Wren%20Halloway">See your Profile</a>');
  expect(html).toMatch(new RegExp(`<div class="account-avatar"><svg class="site-avatar" viewBox="0 0 64 64" role="img" aria-label="Your Avatar" ${DRAWN}>`));
  expect(html).toContain('href="/account/avatar">Change your Avatar</a>');
});
