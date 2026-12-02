// A Profile as the page draws it, and the links that lead to one from a Game's "made by" line.
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { LibraryEntry, Profile } from "../library/library-api.js";
import { profileAddress } from "../library/library-api.js";
import { ProfileEditor } from "./AccountPage.js";
import { Shelf } from "./HomePage.js";
import { GameShown } from "./LibraryGamePage.js";
import { LibraryRow } from "./LibraryPage.js";
import { ProfileShown } from "./ProfilePage.js";

const game = (title: string, extra: Partial<LibraryEntry> = {}): LibraryEntry => ({
  id: title.toLowerCase().replace(/\W+/g, "-"),
  playId: title,
  title,
  players: { min: 4, max: 10 },
  description: "",
  creator: "Wren Halloway",
  madeBy: "AI-made",
  publishedAt: 100,
  plays: 230,
  votes: 51,
  ...extra,
});

const WREN: Profile = {
  name: "Wren Halloway",
  description: "I make Games about arguing over nothing. <b>Second-year</b>, see https://example.com",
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
  const html = renderToStaticMarkup(<ProfileShown profile={{ name: "Nobody Yet", description: "", games: [] }} own={false} />);
  expect(html).toContain("<h1>Nobody Yet</h1>");
  expect(words(html)).toContain("Nobody Yet hasn&#x27;t published a Game yet.");
  expect(html).not.toContain("<li");
});

test("the Avatar's place on a Profile is there and empty: nothing is drawn in it yet", () => {
  const html = renderToStaticMarkup(<ProfileShown profile={WREN} own />);
  expect(html).toContain('<div class="profile-avatar"></div>');
  expect(html).not.toContain("<svg");
  expect(html).not.toContain("Change your Avatar");
});

test("a Profile's address is its Creator's name, made safe for an address", () => {
  expect(profileAddress("Wren Halloway")).toBe("/profile/Wren%20Halloway");
  expect(profileAddress("a/b?c#d")).toBe("/profile/a%2Fb%3Fc%23d");
});

test("a Creator's name links to their Profile in the Library, on a Game's page and on the home page; an Official game's maker links nowhere", () => {
  const theirs = game("Liar's Lecture");
  const official = game("Allotments", { creator: null, madeBy: "Official" });
  const link = '<a href="/profile/Wren%20Halloway">Wren Halloway</a>';

  expect(renderToStaticMarkup(<LibraryRow game={theirs} />)).toContain(link);
  expect(renderToStaticMarkup(<GameShown game={theirs} />)).toContain(link);
  expect(renderToStaticMarkup(<Shelf entries={[theirs]} />)).toContain(link);
  // The words are as they were.
  expect(words(renderToStaticMarkup(<LibraryRow game={theirs} />))).toContain("made by Wren Halloway");
  expect(words(renderToStaticMarkup(<GameShown game={theirs} />))).toContain("AI-made by Wren Halloway");

  for (const html of [renderToStaticMarkup(<LibraryRow game={official} />), renderToStaticMarkup(<GameShown game={official} />), renderToStaticMarkup(<Shelf entries={[official]} />)]) {
    expect(html).not.toContain("/profile/");
  }
  expect(words(renderToStaticMarkup(<LibraryRow game={official} />))).toContain("made by BoilerGames");
  expect(words(renderToStaticMarkup(<GameShown game={official} />))).toContain("An Official game, made by BoilerGames");
});

test("the account's page edits the display name and the Profile's description, and leads to the Profile", () => {
  const me = { id: "a", email: "wren@purdue.edu", displayName: "Wren Halloway", description: "I make Games." };
  const html = renderToStaticMarkup(<ProfileEditor me={me} lengths={{ displayNameMin: 2, displayNameMax: 30, profileDescriptionMax: 300 }} onSaved={() => undefined} />);
  expect(html).toMatch(/<input[^>]*minLength="2"[^>]*maxLength="30"[^>]*value="Wren Halloway"/);
  expect(html).toContain("Save name");
  expect(html).toMatch(/<textarea[^>]*maxLength="300"[^>]*>I make Games.<\/textarea>/);
  expect(html).toContain("Save description");
  expect(words(html)).toContain("Plain text. No links, no pictures.");
  expect(html).toContain('href="/profile/Wren%20Halloway">See your Profile</a>');
});
