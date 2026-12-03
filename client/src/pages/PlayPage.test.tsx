// What a phone shows in a Room, outside a Match: the Lobby, a latecomer's wait, the last Match's
// result, and the lost-connection notice; and, in a Match, that the phone's countdown is the Match's
// timer. (A browser test plays a Match on real phones.)
import type { Room } from "@boilergames/protocol";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { PhoneState } from "../play/phone-seat.js";
import { Phone } from "./PlayPage.js";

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
const seated = (change: Partial<PhoneState> = {}): PhoneState => ({ phase: "seated", room, seatId: "s19", view: null, timerEndsAt: null, online: true, notice: null, ...change });
const nothing = () => undefined;
const draw = (state: PhoneState) => renderToStaticMarkup(<Phone state={state} onJoin={nothing} onAct={nothing} onLeave={nothing} onTryNow={nothing} />);
/** What the page says, without its tags. */
const words = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

test("the top of the phone has the Player's name in their Seat's colour, and the Room Code", () => {
  const html = draw(seated());
  expect(html).toContain('<span class="seat-strip" style="--seat:var(--site-seat-2)">Marco</span>');
  expect(words(html)).toContain("Room FWKP");
  expect(html).toContain("BoilerGames never asks for a password or an email address inside a Game.");
});

test("the Lobby says how many Players are in and which Seat is this Player's", () => {
  const said = words(draw(seated()));
  expect(said).toContain("You&#x27;re in");
  expect(said).toContain("Players 3 of 16 Seats");
  expect(said).toContain("Your Seat 2");
});

test("someone who arrives during a Match is told which Game is on and that they play from the next one", () => {
  const said = words(draw(seated({ room: { ...room, match: { gameId: "g", title: "Hot Takes", look: {} } } })));
  expect(said).toContain("You have a Seat");
  expect(said).toContain("Playing now Hot Takes");
  expect(said).toContain("Your Seat 2");
});

test("the result shows who won, and this Player's own score and place", () => {
  const lastMatch = { title: "Hot Takes", reason: "finished", scores: { s1: 2150, s19: 2400, s21: 1900 } } as const;
  const marco = words(draw(seated({ room: { ...room, lastMatch } })));
  expect(marco).toContain("Hot Takes finished");
  expect(marco).toContain("Marco wins");
  expect(marco).toContain("Your score 2400");
  expect(marco).toContain("Your place 1 of 3");
  const priya = words(draw(seated({ seatId: "s1", room: { ...room, lastMatch } })));
  expect(priya).toContain("Marco wins");
  expect(priya).toContain("Your score 2150");
  expect(priya).toContain("Your place 2 of 3");
});

test("a Player with no score in the last Match (they joined after it) is shown no score and no place", () => {
  const said = words(draw(seated({ room: { ...room, lastMatch: { title: "Hot Takes", reason: "finished", scores: { s1: 5 } } } })));
  expect(said).toContain("Priya wins");
  expect(said).not.toContain("Your score");
  expect(said).not.toContain("Your place");
  expect(said).toContain("Your Seat 2");
});

test("a Match that was stopped with nothing scored says so, with no winner", () => {
  const said = words(draw(seated({ room: { ...room, lastMatch: { title: "Hot Takes", reason: "stopped" } } })));
  expect(said).toContain("Hot Takes was stopped");
  expect(said).not.toContain("wins");
});

test("with the connection lost, the phone says the Seat is kept and offers Try now, with the name and Room Code still in place", () => {
  const html = draw(seated({ online: false }));
  const said = words(html);
  expect(said).toContain("Lost the connection");
  expect(said).toContain("Your Seat is kept");
  expect(html).toMatch(/<button [^>]*>Try now<\/button>/);
  expect(html).toContain('<span class="seat-strip" style="--seat:var(--site-seat-2)">Marco</span>');
  expect(said).toContain("Room FWKP");
});

test("with the connection lost, a quiet link to the home page sits below Try now, which stays the main button, and there is no Leave", () => {
  const html = draw(seated({ online: false }));
  const lost = /<section class="play-area play-lost"[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
  const tryNow = lost.search(/<button [^>]*>Try now<\/button>/);
  const home = lost.search(/<a [^>]*href="\/"[^>]*>Go to the home page<\/a>/);
  expect(tryNow).toBeGreaterThan(-1);
  expect(home).toBeGreaterThan(tryNow);
  // Try now is the big button; the link is quiet and small.
  expect(lost).toMatch(/<button [^>]*class="[^"]*page-button-big[^"]*"[^>]*>Try now/);
  expect(lost).not.toMatch(/<a [^>]*class="[^"]*page-button-big[^"]*"[^>]*>Go to the home page/);
  // A leave can't be sent while offline.
  expect(html).not.toContain("Leave the Room");
});

test("while connected there is no Try now", () => {
  expect(draw(seated())).not.toContain("Try now");
});

test("the phone has no Stop the Match button and no way to change the Game: those are the Host's", () => {
  expect(draw(seated({ room: { ...room, match: { gameId: "g", title: "Hot Takes", look: {} } }, view: { parts: [{ kind: "text", text: "Hello" }] } }))).not.toContain("Stop");
});

test("a seated phone's foot has Report a problem beside Privacy, in the Lobby and on the result; during a Match the Controller has no foot", () => {
  const foot = (html: string) => /<footer[\s\S]*<\/footer>/.exec(html)?.[0] ?? "";
  const lastMatch = { title: "Hot Takes", reason: "finished", scores: { s19: 3 } } as const;
  for (const html of [draw(seated()), draw(seated({ room: { ...room, lastMatch } }))]) {
    expect(foot(html)).toContain('<a href="/privacy">Privacy</a>');
    expect(foot(html)).toMatch(/<a href="mailto:hello@boilergames\.party[^"]*">Report a problem<\/a>/);
  }
  const playing = draw(seated({ room: { ...room, match: { gameId: "g", title: "Hot Takes", look: {} } }, view: { parts: [{ kind: "text", text: "Hello" }] } }));
  expect(playing).not.toContain("<footer");
  expect(playing).not.toContain("Report a problem");
});

test("the Lobby names the Game the Host has chosen", () => {
  const said = words(draw(seated({ room: { ...room, chosen: "Dorm Detective" } })));
  expect(said).toContain("Chosen Dorm Detective");
  expect(said).not.toContain("The Host is picking a Game.");
});

test("with no Game chosen yet, the Lobby says the Host is picking one", () => {
  const said = words(draw(seated()));
  expect(said).toContain("The Host is picking a Game.");
  expect(said).not.toContain("Chosen");
});

test("after a Match, the result also names the Game chosen for the next one", () => {
  const said = words(draw(seated({ room: { ...room, chosen: "Allotments", lastMatch: { title: "Hot Takes", reason: "finished", scores: { s19: 3 } } } })));
  expect(said).toContain("Chosen Allotments");
});

test("during a Match, a timer Part on the phone counts down to the end of the Match's timer the phone was sent", () => {
  const timerEndsAt = Date.now() + 30_000;
  const html = draw(seated({ room: { ...room, match: { gameId: "g", title: "Hot Takes", look: {} } }, view: { parts: [{ kind: "timer" }] }, timerEndsAt }));
  expect(html).toContain('role="timer" aria-label="30 seconds left"');
});
