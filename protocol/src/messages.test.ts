import { MAX_PLAYERS } from "@boilergames/sdk/v1/engine";
import { expect, test } from "vitest";
import { phoneToServer, MAX_SEATS, PROTOCOL_VERSION, screenToServer, serverToPhone, type Room } from "./index.js";

const v = PROTOCOL_VERSION;
const room: Room = {
  code: "KRWM",
  seats: [{ id: "s1", number: 1, name: "Ada", connected: true }],
  screenConnected: true,
  match: null,
  lastMatch: null,
  chosen: null,
};

test("a phone's join is accepted, and its name is trimmed", () => {
  expect(phoneToServer.parse({ type: "join", v, code: "KRWM", name: "  Ada " })).toEqual({
    type: "join",
    v,
    code: "KRWM",
    name: "Ada",
  });
});

test.each([
  ["a message type that doesn't exist", { type: "becomeHost", v, code: "KRWM" }],
  ["a Room Code that isn't four letters", { type: "join", v, code: "krwm1", name: "Ada" }],
  ["an empty name", { type: "join", v, code: "KRWM", name: "   " }],
  ["a name that is too long", { type: "join", v, code: "KRWM", name: "A".repeat(17) }],
  ["a field the message doesn't have", { type: "leave", seatId: "s2" }],
  ["a page from before the messages changed", { type: "join", v: v + 1, code: "KRWM", name: "Ada" }],
  ["something that isn't an object", "join"],
])("a phone's message is refused: %s", (_what, message) => {
  expect(phoneToServer.safeParse(message).success).toBe(false);
});

test("the server passes a view and an action along without knowing what is in them", () => {
  const views = { type: "views", views: { s1: { parts: [{ kind: "text", text: "hi" }] } }, timerMs: 30_000 };
  expect(screenToServer.parse(views)).toEqual(views);
  const action = { type: "action", action: { type: "vote", for: "s2" } };
  expect(phoneToServer.parse(action)).toEqual(action);
});

test("a Match's look must be real colours", () => {
  const start = (background: string) => ({
    type: "startMatch",
    match: { gameId: "best-word", title: "Best Word", look: { colors: { background }, font: "poster" } },
  });
  expect(screenToServer.safeParse(start("#14213d")).success).toBe(true);
  expect(screenToServer.safeParse(start("url(https://example.com)")).success).toBe(false);
});

test("a phone is given its Seat, its secret and the whole Room", () => {
  const seated = { type: "seated", seatId: "s1", seatToken: "t".repeat(32), room };
  expect(serverToPhone.parse(seated)).toEqual(seated);
});

test("a Room seats exactly as many Players as a Match may hold", () => {
  // Two packages each write this 16: protocol is loaded by a phone's page, which must not load the Engine for a number.
  expect(MAX_SEATS).toBe(MAX_PLAYERS);
});

test("the Screen says which Game is chosen, by its title, or that none is", () => {
  expect(screenToServer.safeParse({ type: "chooseGame", title: "Sum It Up" }).success).toBe(true);
  expect(screenToServer.safeParse({ type: "chooseGame", title: null }).success).toBe(true);
});

test.each([
  ["no title", { type: "chooseGame" }],
  ["an empty title", { type: "chooseGame", title: "" }],
  ["a title longer than a Game's may be", { type: "chooseGame", title: "x".repeat(61) }],
  ["a title that isn't text", { type: "chooseGame", title: 7 }],
  ["anything more than the title", { type: "chooseGame", title: "Sum It Up", gameId: "sum-it-up" }],
])("a chosen Game with %s is refused", (_what, message) => {
  expect(screenToServer.safeParse(message).success).toBe(false);
});

test("a phone can't say which Game is chosen", () => {
  expect(phoneToServer.safeParse({ type: "chooseGame", title: "Sum It Up" }).success).toBe(false);
});

test("the Room a phone is sent says which Game is chosen, and one that doesn't say is refused", () => {
  expect(serverToPhone.safeParse({ type: "room", room: { ...room, chosen: "Sum It Up" } }).success).toBe(true);
  expect(serverToPhone.safeParse({ type: "room", room: { ...room, chosen: "x".repeat(61) } }).success).toBe(false);
  const { chosen: _chosen, ...without } = room;
  expect(serverToPhone.safeParse({ type: "room", room: without }).success).toBe(false);
});

test("the messages changed shape, so the version did: a page from before is told to reload", () => {
  expect(PROTOCOL_VERSION).toBe(2);
});
