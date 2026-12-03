// The Screen's Lobby as the room sees it: each Player's name in their Seat's colour, the Games to
// pick from, the chosen one, and the last Match's result; and the page before it, while the Room is
// opening. (A browser test plays a Match on it.)
import type { Room } from "@boilergames/protocol";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import type { PhoneState } from "../play/phone-seat.js";
import type { GameListing } from "../screen/screen-room.js";
import { Phone } from "./PlayPage.js";
import { Lobby, needs, Opening } from "./ScreenPage.js";

const room: Room = {
  code: "FWKP",
  seats: [
    { id: "s1", number: 1, name: "Priya", connected: true },
    { id: "s19", number: 2, name: "Marco", connected: true },
    { id: "s21", number: 5, name: "Ava K.", connected: false },
  ],
  screenConnected: true,
  match: null,
  lastMatch: null,
  chosen: null,
};
const games: GameListing[] = [
  { id: "hot-takes", title: "Hot Takes", players: { min: 3, max: 8 }, madeBy: "Official" },
  { id: "v-lecture", title: "Liar's Lecture", players: { min: 4, max: 10 }, creator: "Wren Halloway", uploaded: true, madeBy: "AI-made" },
  { id: "v-dorm", title: "Dorm Detective", players: { min: 8, max: 16 }, creator: "quietkazoo", uploaded: true, madeBy: "Uploaded" },
];
const nothing = () => undefined;
const draw = (change: Partial<Parameters<typeof Lobby>[0]> = {}) =>
  renderToStaticMarkup(<Lobby room={room} games={games} trying={null} chosenId={null} notice={null} online host="boilergames.party" onChoose={nothing} onStart={nothing} onRemove={nothing} {...change} />);
/** What the page says, without its tags. */
const words = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
/** The strip a page draws for the Player called `name`. */
const strip = (html: string, name: string) => new RegExp(`<span class="seat-strip"[^>]*>${name}`).exec(html)?.[0];

test("the Lobby shows the Room Code, where to go, and how many of the Seats are taken", () => {
  const html = draw();
  expect(html).toContain('aria-label="Room Code">FWKP<');
  const said = words(html);
  expect(said).toContain("boilergames.party");
  expect(said).toContain("3 / 16 Seats");
});

test("each Player's name is in their Seat's colour, and a Player who is away is marked and greyed", () => {
  const html = draw();
  expect(strip(html, "Priya")).toBe('<span class="seat-strip" style="--seat:var(--site-seat-1)">Priya');
  expect(strip(html, "Marco")).toBe('<span class="seat-strip" style="--seat:var(--site-seat-2)">Marco');
  expect(html).toMatch(/<li class="screen-seat" data-connected="false">.*away.*Ava K\./);
  expect(html).toContain('aria-label="Remove Marco"');
});

test("a Player's colour is the same on the Screen's Lobby and on that Player's own phone", () => {
  const lobby = draw();
  for (const seat of room.seats) {
    const state: PhoneState = { phase: "seated", room, seatId: seat.id, view: null, timerEndsAt: null, online: true, notice: null };
    const phone = renderToStaticMarkup(<Phone state={state} onJoin={nothing} onAct={nothing} onLeave={nothing} onTryNow={nothing} />);
    expect(strip(phone, seat.name), seat.name).toBe(strip(lobby, seat.name));
  }
});

test("a Player keeps their colour when the Players before them leave: it goes by the Seat, not the place in the list", () => {
  const html = draw({ room: { ...room, seats: [room.seats[2]!] } });
  expect(strip(html, "Ava K.")).toBe('<span class="seat-strip" style="--seat:var(--site-seat-5)">Ava K.');
});

test("each Game in the list says who made it, how, and how many Players it takes", () => {
  const said = words(draw());
  expect(said).toContain("Hot Takes made by BoilerGames 3–8 Official");
  expect(said).toContain("Liar&#x27;s Lecture made by Wren Halloway 4–10 AI-made");
  expect(said).toContain("Dorm Detective made by quietkazoo 8–16 Uploaded");
});

test("nothing can be started until a Game is chosen", () => {
  const html = draw();
  expect(html).toMatch(/<button [^>]*disabled=""[^>]*>Start<\/button>/);
  expect(html).not.toContain('aria-label="Start ');
});

test("the chosen Game can be started when the Players fit it, and says what it needs when they don't", () => {
  const fits = draw({ chosenId: "hot-takes" });
  expect(fits).toMatch(/<section [^>]*aria-label="Chosen"/);
  expect(fits).toMatch(/<button [^>]*aria-label="Start Hot Takes"[^>]*>Start<\/button>/);
  expect(fits).not.toMatch(/<button [^>]*aria-label="Start Hot Takes"[^>]*disabled/);
  expect(words(fits)).toContain("Takes 3 to 8 Players. 3 are here.");

  const tooFew = draw({ chosenId: "v-dorm" });
  expect(tooFew).toMatch(/<button [^>]*aria-label="Start Dorm Detective"[^>]*disabled=""/);
  expect(words(tooFew)).toContain("Needs 8 Players. 5 more to start.");
});

test("the chosen Game's description is under its title in the Chosen panel", () => {
  const described = games.map((game) => (game.id === "hot-takes" ? { ...game, description: "Everyone answers the same prompt, then votes for the spiciest take." } : game));
  const chosen = /<section [^>]*aria-label="Chosen".*?<\/section>/.exec(draw({ games: described, chosenId: "hot-takes" }))?.[0] ?? "";
  expect(words(chosen)).toContain("Hot Takes Everyone answers the same prompt, then votes for the spiciest take. Takes 3 to 8 Players.");
});

test("a Game with no description shows none, and a Creator's own Version without one is tried out as before", () => {
  const plain = /<section [^>]*aria-label="Chosen".*?<\/section>/.exec(draw({ games: games.map((game) => ({ ...game, description: "" })), chosenId: "hot-takes" }))?.[0] ?? "";
  expect(plain).not.toContain("screen-chosen-about");
  expect(words(plain)).toContain("Hot Takes Takes 3 to 8 Players.");

  const trying: GameListing = { id: "v-mine", title: "Best Word", players: { min: 2, max: 8 }, creator: "Ada", uploaded: true };
  const mine = /<section [^>]*aria-label="Trying out".*?<\/section>/.exec(draw({ trying, chosenId: "v-mine" }))?.[0] ?? "";
  expect(mine).not.toContain("screen-chosen-about");
  expect(words(mine)).toContain("Best Word Takes 2 to 8 Players. 3 are here. Your Version");
  expect(mine).toMatch(/<button [^>]*aria-label="Start Best Word"/);
});

test("what a Game needs, in words", () => {
  expect(needs({ min: 3, max: 8 }, 2)).toEqual({ fits: false, line: "Needs 3 Players.", more: "1 more to start." });
  expect(needs({ min: 3, max: 8 }, 9)).toEqual({ fits: false, line: "Takes at most 8 Players.", more: "1 too many." });
  expect(needs({ min: 3, max: 8 }, 8)).toEqual({ fits: true, line: "Takes 3 to 8 Players. 8 are here.", more: null });
  expect(needs({ min: 4, max: 4 }, 4)).toEqual({ fits: true, line: "Takes 4 Players. 4 are here.", more: null });
});

test("a Version its Creator is trying out is chosen already, first in the list, and marked as theirs alone", () => {
  const trying: GameListing = { id: "v-mine", title: "Best Word", players: { min: 2, max: 8 }, creator: "Ada", uploaded: true };
  const html = draw({ trying, chosenId: "v-mine" });
  expect(html).toMatch(/<section [^>]*aria-label="Trying out"/);
  expect(html).toMatch(/<button [^>]*aria-label="Start Best Word"/);
  expect(words(html)).toContain("only you can play until you publish it");
  expect(html.indexOf("Choose Best Word")).toBeLessThan(html.indexOf("Choose Hot Takes"));
});

test("the last Match's result shows the winner and every score, each Player in their Seat's colour", () => {
  const html = draw({ room: { ...room, lastMatch: { title: "Hot Takes", reason: "finished", scores: { s1: 2150, s19: 2400, s21: 1900 } } } });
  const result = /<section class="screen-result".*?<\/section>/.exec(html)?.[0] ?? "";
  expect(words(result)).toContain("Hot Takes finished");
  expect(words(result)).toMatch(/Marco\s+wins/);
  expect(words(result)).toMatch(/1 Marco 2400 2 Priya 2150 3 Ava K\. 1900/);
  expect(strip(result, "Marco")).toBe('<span class="seat-strip" style="--seat:var(--site-seat-2)">Marco');
  expect(strip(result, "Ava K.")).toBe('<span class="seat-strip" style="--seat:var(--site-seat-5)">Ava K.');
  // The Room Code stays on the Screen for anyone who joins between Matches.
  expect(html).toContain('aria-label="Room Code">FWKP<');
});

test("the Lobby's foot has a way home, beside Privacy", () => {
  const foot = /<footer [^>]*>.*?<\/footer>/.exec(draw())?.[0] ?? "";
  expect(foot).toContain('<a href="/">Home</a>');
  expect(foot).toContain('<a href="/privacy">Privacy</a>');
});

test("a phone's page has no Home link in its foot: only the Lobby's has one", () => {
  const state: PhoneState = { phase: "seated", room, seatId: "s1", view: null, timerEndsAt: null, online: true, notice: null };
  const phone = renderToStaticMarkup(<Phone state={state} onJoin={nothing} onAct={nothing} onLeave={nothing} onTryNow={nothing} />);
  expect(phone).not.toContain(">Home</a>");
});

test("the Lobby has no Stop the Match button", () => {
  expect(draw({ chosenId: "hot-takes" })).not.toContain("Stop");
});

describe("the Screen while its Room is opening", () => {
  const opening = (stillTrying: boolean, notice: string | null = null) => renderToStaticMarkup(<Opening stillTrying={stillTrying} notice={notice} onTryNow={nothing} />);

  test("for the first few seconds it only says a Room is opening", () => {
    const html = opening(false);
    expect(words(html).trim()).toBe("Opening a Room…");
    expect(html).not.toContain("Try now");
    expect(html).not.toContain('href="/"');
  });

  test("once the Room is slow to come, it still says a Room is opening, and adds that it is still trying, Try now and a way home", () => {
    const html = opening(true);
    const said = words(html);
    expect(said).toContain("Opening a Room…");
    expect(html).toMatch(/<section [^>]*role="status"[^>]*><h1>Can&#x27;t reach the Room yet<\/h1>/);
    expect(said).toContain("Trying again every few seconds.");
    expect(html).toMatch(/<button [^>]*>Try now<\/button>/);
    expect(html).toContain('<a class="trying-again-home" href="/">Go to the home page</a>');
    // A waiting page, not an error page: not the page that says no Room could be opened.
    expect(html).not.toContain("screen-stopped");
  });

  test("a notice for the Host still shows while it waits", () => {
    expect(words(opening(true, "The server didn't understand something."))).toContain("The server didn&#x27;t understand something.");
  });
});
