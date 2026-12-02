// The rules of Rooms and Seats, with a fake clock and a fake `send`. Every message the layer sends is
// checked against the protocol's schema for whoever receives it, and no token may ever reach anyone
// but its owner.
import { MAX_SEATS, PHONE_MESSAGES_PER_SECOND, SCREEN_MESSAGES_PER_SECOND, serverToPhone, serverToScreen, type PhoneToServer, type Room, type ScreenToServer } from "@boilergames/protocol";
import { describe, expect, test, vi } from "vitest";
import { checkDrawing, MAX_DRAWING_POINTS, MAX_STROKES } from "@boilergames/sdk/v1/check";
import { MAX_VIEW_BYTES } from "@boilergames/sdk/v1/engine";
import {
  CLOSE_AT_TIMES_THE_LIMIT,
  DEFAULT_MAX_ROOMS,
  FAILED_TRIES_PER_MINUTE,
  FIRST_MESSAGE_MS,
  MAX_ACTION_BYTES,
  ROOMS_OPENED_PER_MINUTE,
  EMPTY_ROOM_GRACE_MS,
  MAX_OPEN_ROOMS_PER_ADDRESS,
  Rooms,
  SCREEN_GRACE_MS,
  SEAT_GRACE_MS,
  type Clock,
  type EndedMatch,
  type Incoming,
} from "./rooms.js";

class FakeClock implements Clock {
  time = 1_000_000;
  #timers: { at: number; run: () => void; cancelled: boolean }[] = [];
  now = () => this.time;
  setTimeout = (run: () => void, ms: number) => {
    const timer = { at: this.time + ms, run, cancelled: false };
    this.#timers.push(timer);
    return () => void (timer.cancelled = true);
  };
  /** Moves time on, running every timer that comes due, in order. */
  advance(ms: number): void {
    const until = this.time + ms;
    for (;;) {
      const due = this.#timers.filter((t) => !t.cancelled && t.at <= until).sort((a, b) => a.at - b.at)[0];
      if (due === undefined) break;
      this.time = due.at;
      due.cancelled = true;
      due.run();
    }
    this.time = until;
  }
  pending(): number {
    return this.#timers.filter((t) => !t.cancelled).length;
  }
}

type Sent = { type: string; [key: string]: unknown };

/** A Rooms layer with a fake clock, recording what it sends to and closes on each connection. */
function harness(randomBytes?: (size: number) => Buffer, maxRooms?: number, onMatchEnd?: (ended: EndedMatch) => void) {
  const clock = new FakeClock();
  const inbox = new Map<string, Sent[]>();
  const closed = new Set<string>();
  const side = new Map<string, "screen" | "phone">();
  /** Every token handed out, and the one connection allowed to see it. */
  const owners = new Map<string, Set<string>>();
  let next = 0;

  const rooms = new Rooms({
    clock,
    ...(randomBytes === undefined ? {} : { randomBytes }),
    ...(maxRooms === undefined ? {} : { maxRooms }),
    ...(onMatchEnd === undefined ? {} : { onMatchEnd }),
    send(connection, message) {
      expect(closed.has(connection), `sent ${message.type} to a closed connection`).toBe(false);
      const schema = side.get(connection) === "screen" ? serverToScreen : serverToPhone;
      const checked = schema.safeParse(message);
      expect(checked.success, `${message.type} to ${connection}: ${JSON.stringify(checked.error?.issues)}`).toBe(true);
      const text = JSON.stringify(message);
      for (const [token, allowed] of owners) expect(!text.includes(token) || allowed.has(connection), `a token reached ${connection}`).toBe(true);
      if (message.type === "roomOpened" || message.type === "seated") {
        const token = message.type === "roomOpened" ? message.hostToken : message.seatToken;
        const allowed = owners.get(token) ?? new Set();
        allowed.add(connection);
        owners.set(token, allowed);
      }
      inbox.get(connection)?.push(message as Sent);
    },
    close(connection) {
      closed.add(connection);
    },
  });

  const connect = (kind: "screen" | "phone", address = "10.0.0.1") => {
    const id = `c${++next}`;
    inbox.set(id, []);
    side.set(id, kind);
    rooms.connected(id, address);
    return id;
  };
  const say = (id: string, message: ScreenToServer | PhoneToServer) => {
    // Whoever presents a token is its owner on this socket: a phone or Screen coming back.
    if (message.type === "rejoin" || message.type === "resumeRoom") {
      const token = message.type === "rejoin" ? message.seatToken : message.hostToken;
      owners.get(token)?.add(id);
    }
    rooms.received(id, { ok: true, message });
  };
  const messages = (id: string) => inbox.get(id) ?? [];
  const last = (id: string) => messages(id).at(-1);
  const lastRoom = (id: string): Room => {
    const found = [...messages(id)].reverse().find((m) => m.type === "room" || m.type === "roomOpened" || m.type === "seated");
    if (found === undefined) throw new Error(`${id} has had no Room`);
    return found["room"] as Room;
  };

  const openRoom = (address?: string) => {
    const screen = connect("screen", address);
    say(screen, { type: "openRoom", v: 2 });
    const opened = last(screen)!;
    return { screen, code: (opened["room"] as Room).code, hostToken: opened["hostToken"] as string };
  };
  const join = (code: string, name: string, address?: string) => {
    const phone = connect("phone", address);
    say(phone, { type: "join", v: 2, code, name });
    const seated = messages(phone).find((m) => m.type === "seated");
    return { phone, seatId: seated?.["seatId"] as string, seatToken: seated?.["seatToken"] as string };
  };
  const rejoin = (code: string, seatToken: string, address?: string) => {
    const phone = connect("phone", address);
    say(phone, { type: "rejoin", v: 2, code, seatToken });
    return phone;
  };

  return { rooms, clock, connect, say, messages, last, lastRoom, closed, openRoom, join, rejoin };
}

const MATCH = { gameId: "sum-it-up", title: "Sum It Up", look: {} };

describe("opening a Room", () => {
  test("gives the Screen a four-letter code without I or O, a 32-hex host token, and an empty Room", () => {
    const h = harness();
    const { screen, code, hostToken } = h.openRoom();
    expect(code).toMatch(/^[A-HJ-NP-Z]{4}$/);
    expect(hostToken).toMatch(/^[0-9a-f]{32}$/);
    expect(h.last(screen)).toEqual({ type: "roomOpened", hostToken, room: { code, seats: [], screenConnected: true, match: null, lastMatch: null, chosen: null } });
  });

  test("never gives two live Rooms the same code, and a closed Room's code can come back", () => {
    // Random bytes that spell AAAA, then AAAA again, then BBBB.
    const bytes = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1];
    let tokens = 0;
    const h = harness((size) => (size === 4 ? Buffer.from(bytes.splice(0, 4)) : Buffer.alloc(size, ++tokens)));
    const first = h.openRoom();
    const second = h.openRoom();
    expect([first.code, second.code]).toEqual(["AAAA", "BBBB"]);
    h.say(first.screen, { type: "closeRoom" });
    bytes.push(0, 0, 0, 0);
    expect(h.openRoom().code).toBe("AAAA");
  });

  test("a socket's first message must open, resume, join or rejoin: anything else is refused and the socket closed", () => {
    const h = harness();
    const phone = h.connect("phone");
    h.say(phone, { type: "action", action: { type: "tap" } });
    expect(h.messages(phone)).toEqual([{ type: "refused", reason: "badMessage" }]);
    expect(h.closed.has(phone)).toBe(true);

    for (const refusal of ["badMessage", "oldPage"] as const) {
      const other = h.connect("phone");
      h.rooms.received(other, { ok: false, refusal } satisfies Incoming);
      expect(h.messages(other)).toEqual([{ type: "refused", reason: refusal }]);
      expect(h.closed.has(other)).toBe(true);
    }
  });

  test("a bad message after the first is refused, but the socket stays", () => {
    const h = harness();
    const { screen } = h.openRoom();
    h.rooms.received(screen, { ok: false, refusal: "badMessage" });
    expect(h.last(screen)).toEqual({ type: "refused", reason: "badMessage" });
    h.say(screen, { type: "openRoom", v: 2 });
    expect(h.last(screen)).toEqual({ type: "refused", reason: "badMessage" });
    expect(h.closed.has(screen)).toBe(false);
  });
});

describe("joining", () => {
  test("seats the phone, gives it a 32-hex Seat token, and sends the whole Room to the Screen and every phone", () => {
    const h = harness();
    const { screen, code } = h.openRoom();
    const ada = h.join(code, "Ada");
    expect(ada.seatToken).toMatch(/^[0-9a-f]{32}$/);
    const ben = h.join(code, "Ben");
    const seats = [
      { id: ada.seatId, number: 1, name: "Ada", connected: true },
      { id: ben.seatId, number: 2, name: "Ben", connected: true },
    ];
    expect(h.lastRoom(screen).seats).toEqual(seats);
    expect(h.lastRoom(ada.phone).seats).toEqual(seats);
    expect(h.lastRoom(ben.phone).seats).toEqual(seats);
  });

  test("tells two Players with the same name apart, whatever its case", () => {
    const h = harness();
    const { screen, code } = h.openRoom();
    for (const name of ["Ada", "Ada", "ada", "Ben"]) h.join(code, name);
    expect(h.lastRoom(screen).seats.map((s) => s.name)).toEqual(["Ada", "Ada (2)", "ada (3)", "Ben"]);
  });

  test(`holds at most ${MAX_SEATS} Seats: the next is refused with roomFull and closed`, () => {
    const h = harness();
    const { code } = h.openRoom();
    for (let i = 0; i < MAX_SEATS; i++) h.join(code, `P${i}`, `10.0.${i}.1`);
    const late = h.join(code, "Late", "10.1.0.1");
    expect(h.messages(late.phone)).toEqual([{ type: "refused", reason: "roomFull" }]);
    expect(h.closed.has(late.phone)).toBe(true);
  });

  test("a code that names no live Room is refused with noSuchRoom, for join, rejoin and resumeRoom", () => {
    const h = harness();
    const phone = h.join("ZZZZ", "Ada").phone;
    expect(h.messages(phone)).toEqual([{ type: "refused", reason: "noSuchRoom" }]);
    const again = h.rejoin("ZZZZ", "0".repeat(32));
    expect(h.messages(again)).toEqual([{ type: "refused", reason: "noSuchRoom" }]);
    const screen = h.connect("screen");
    h.say(screen, { type: "resumeRoom", v: 2, code: "ZZZZ", hostToken: "0".repeat(32) });
    expect(h.messages(screen)).toEqual([{ type: "refused", reason: "noSuchRoom" }]);
    expect([phone, again, screen].every((c) => h.closed.has(c))).toBe(true);
  });
});

describe("phones coming and going", () => {
  test(`a phone that drops keeps its Seat, marked not connected, for ${SEAT_GRACE_MS / 1000} seconds, then loses it`, () => {
    const h = harness();
    const { screen, code } = h.openRoom();
    const ada = h.join(code, "Ada");
    h.rooms.disconnected(ada.phone);
    expect(h.lastRoom(screen).seats).toEqual([{ id: ada.seatId, number: 1, name: "Ada", connected: false }]);
    h.clock.advance(SEAT_GRACE_MS - 1);
    expect(h.lastRoom(screen).seats).toHaveLength(1);
    h.clock.advance(1);
    expect(h.lastRoom(screen).seats).toEqual([]);
    // Too late: the Seat is gone, so its token takes nothing back.
    const back = h.rejoin(code, ada.seatToken);
    expect(h.messages(back)).toEqual([{ type: "refused", reason: "badToken" }]);
  });

  test("rejoin with the right token takes the Seat back; a wrong token is refused with badToken and closed", () => {
    const h = harness();
    const { screen, code } = h.openRoom();
    const ada = h.join(code, "Ada");
    h.rooms.disconnected(ada.phone);
    const wrong = h.rejoin(code, "f".repeat(32));
    expect(h.messages(wrong)).toEqual([{ type: "refused", reason: "badToken" }]);
    expect(h.closed.has(wrong)).toBe(true);
    const back = h.rejoin(code, ada.seatToken);
    expect(h.messages(back)[0]).toMatchObject({ type: "seated", seatId: ada.seatId, seatToken: ada.seatToken });
    expect(h.lastRoom(screen).seats).toEqual([{ id: ada.seatId, number: 1, name: "Ada", connected: true }]);
    // The grace period was cancelled: nothing happens when it would have run out.
    h.clock.advance(SEAT_GRACE_MS * 2);
    expect(h.lastRoom(screen).seats).toHaveLength(1);
  });

  test("leave takes the Seat at once and tells the phone `left`; removeSeat tells it `removed`", () => {
    const h = harness();
    const { screen, code } = h.openRoom();
    const ada = h.join(code, "Ada");
    const ben = h.join(code, "Ben");
    h.say(ada.phone, { type: "leave" });
    expect(h.last(ada.phone)).toEqual({ type: "closed", reason: "left" });
    expect(h.closed.has(ada.phone)).toBe(true);
    h.say(screen, { type: "removeSeat", seatId: ben.seatId });
    expect(h.last(ben.phone)).toEqual({ type: "closed", reason: "removed" });
    expect(h.closed.has(ben.phone)).toBe(true);
    expect(h.lastRoom(screen).seats).toEqual([]);
  });
});

describe("how many Rooms are open (what a release waits on)", () => {
  test("none before the first Room, one for each Room open, one fewer once a Host closes theirs", () => {
    const h = harness();
    expect(h.rooms.openRooms()).toBe(0);
    const { screen } = h.openRoom();
    expect(h.rooms.openRooms()).toBe(1);
    h.openRoom("10.9.0.2");
    expect(h.rooms.openRooms()).toBe(2);
    h.say(screen, { type: "closeRoom" });
    expect(h.rooms.openRooms()).toBe(1);
  });

  test("a Room whose Screen dropped still counts while it waits for the Screen, and no longer once it closes", () => {
    const h = harness();
    const { screen, code } = h.openRoom();
    h.join(code, "Ada");
    h.rooms.disconnected(screen);
    h.clock.advance(SCREEN_GRACE_MS - 1);
    expect(h.rooms.openRooms()).toBe(1);
    h.clock.advance(1);
    expect(h.rooms.openRooms()).toBe(0);
  });
});

describe("the Screen coming and going", () => {
  test(`a Screen that drops leaves the Room open for ${SCREEN_GRACE_MS / 60_000} minutes, then it closes with screenGone`, () => {
    const h = harness();
    const { screen, code } = h.openRoom();
    const ada = h.join(code, "Ada");
    h.rooms.disconnected(screen);
    expect(h.lastRoom(ada.phone).screenConnected).toBe(false);
    h.clock.advance(SCREEN_GRACE_MS - 1);
    expect(h.closed.has(ada.phone)).toBe(false);
    h.clock.advance(1);
    expect(h.last(ada.phone)).toEqual({ type: "closed", reason: "screenGone" });
    expect(h.closed.has(ada.phone)).toBe(true);
    expect(h.join(code, "Late").seatId).toBeUndefined();
  });

  test(`a Room with no Seats whose Screen drops closes after ${EMPTY_ROOM_GRACE_MS / 1000} seconds`, () => {
    const h = harness();
    const { screen, code } = h.openRoom();
    h.rooms.disconnected(screen);
    // Still open just before the minute is up...
    h.clock.advance(EMPTY_ROOM_GRACE_MS - 1);
    expect(h.messages(h.join(code, "Early", "10.7.0.1").phone)[0]?.type).toBe("seated");
    // ...and another empty Room is closed once it is.
    const other = h.openRoom("10.7.0.2");
    h.rooms.disconnected(other.screen);
    h.clock.advance(EMPTY_ROOM_GRACE_MS);
    expect(h.messages(h.join(other.code, "Late", "10.7.0.3").phone)).toEqual([{ type: "refused", reason: "noSuchRoom" }]);
  });

  test("the last Seat leaving while the Screen is away shortens the wait to the empty Room's", () => {
    const h = harness();
    const { screen, code } = h.openRoom();
    const ada = h.join(code, "Ada");
    h.rooms.disconnected(screen);
    h.clock.advance(10_000);
    h.say(ada.phone, { type: "leave" });
    h.clock.advance(EMPTY_ROOM_GRACE_MS);
    expect(h.messages(h.join(code, "Late", "10.7.1.1").phone)).toEqual([{ type: "refused", reason: "noSuchRoom" }]);
  });

  test("resumeRoom with the host token takes the Room back; a wrong one is refused with badToken", () => {
    const h = harness();
    const { screen, code, hostToken } = h.openRoom();
    const ada = h.join(code, "Ada");
    h.rooms.disconnected(screen);
    const wrong = h.connect("screen");
    h.say(wrong, { type: "resumeRoom", v: 2, code, hostToken: "e".repeat(32) });
    expect(h.messages(wrong)).toEqual([{ type: "refused", reason: "badToken" }]);
    const back = h.connect("screen");
    h.say(back, { type: "resumeRoom", v: 2, code, hostToken });
    expect(h.messages(back)).toEqual([{ type: "roomOpened", hostToken, room: { code, seats: [{ id: ada.seatId, number: 1, name: "Ada", connected: true }], screenConnected: true, match: null, lastMatch: null, chosen: null } }]);
    expect(h.lastRoom(ada.phone).screenConnected).toBe(true);
    h.clock.advance(SCREEN_GRACE_MS * 2);
    expect(h.closed.has(ada.phone)).toBe(false);
  });

  test("closeRoom tells every phone and the Screen hostClosed, closes them, and frees the code", () => {
    const h = harness();
    const { screen, code } = h.openRoom();
    const ada = h.join(code, "Ada");
    h.say(screen, { type: "closeRoom" });
    expect(h.last(ada.phone)).toEqual({ type: "closed", reason: "hostClosed" });
    expect(h.last(screen)).toEqual({ type: "closed", reason: "hostClosed" });
    expect(h.closed.has(ada.phone) && h.closed.has(screen)).toBe(true);
  });
});

describe("a Match", () => {
  function playing() {
    const h = harness();
    const room = h.openRoom();
    const ada = h.join(room.code, "Ada");
    const ben = h.join(room.code, "Ben");
    h.say(room.screen, { type: "startMatch", match: MATCH });
    return { h, ...room, ada, ben };
  }

  test("startMatch is sent to everyone in the Room; views gives each phone only its own View, with the time left", () => {
    const { h, screen, ada, ben } = playing();
    expect(h.lastRoom(ada.phone).match).toEqual(MATCH);
    h.say(screen, { type: "views", views: { [ada.seatId]: { parts: ["for Ada"] }, [ben.seatId]: { parts: ["for Ben"] } }, timerMs: 30_000 });
    expect(h.last(ada.phone)).toEqual({ type: "view", view: { parts: ["for Ada"] }, timerMs: 30_000 });
    expect(h.last(ben.phone)).toEqual({ type: "view", view: { parts: ["for Ben"] }, timerMs: 30_000 });
  });

  test("a phone that comes back during a Match is sent its latest View at once, with the time left now", () => {
    const { h, screen, code, ada } = playing();
    h.say(screen, { type: "views", views: { [ada.seatId]: { parts: ["latest"] } }, timerMs: 30_000 });
    h.rooms.disconnected(ada.phone);
    h.clock.advance(12_000);
    const back = h.rejoin(code, ada.seatToken);
    expect(h.last(back)).toEqual({ type: "view", view: { parts: ["latest"] }, timerMs: 18_000 });
  });

  test("a new Match forgets every View; endMatch forgets them too and records how the Match ended", () => {
    const { h, screen, code, ada } = playing();
    h.say(screen, { type: "views", views: { [ada.seatId]: { parts: ["old"] } }, timerMs: null });
    h.say(screen, { type: "startMatch", match: MATCH });
    h.rooms.disconnected(ada.phone);
    const back = h.rejoin(code, ada.seatToken);
    expect(h.messages(back).some((m) => m.type === "view")).toBe(false);

    h.say(screen, { type: "endMatch", reason: "finished", scores: { [ada.seatId]: 3 } });
    const room = h.lastRoom(screen);
    expect(room.match).toBeNull();
    expect(room.lastMatch).toEqual({ title: "Sum It Up", reason: "finished", scores: { [ada.seatId]: 3 } });
  });

  test("the result keeps scores and winners only for Seats in the Room, so it can't grow past 16 entries", () => {
    const { h, screen, ada, ben } = playing();
    const scores: Record<string, number> = { [ada.seatId]: 2, [ben.seatId]: 1 };
    for (let i = 0; i < 5_000; i++) scores[`x${i}`] = i;
    h.say(screen, { type: "endMatch", reason: "finished", scores, winners: [ada.seatId, "x1"] });
    expect(h.lastRoom(screen).lastMatch).toEqual({ title: "Sum It Up", reason: "finished", scores: { [ada.seatId]: 2, [ben.seatId]: 1 }, winners: [ada.seatId] });
  });

  test("views and endMatch with no Match running change nothing", () => {
    const h = harness();
    const { screen, code } = h.openRoom();
    const ada = h.join(code, "Ada");
    const before = h.messages(ada.phone).length;
    h.say(screen, { type: "views", views: { [ada.seatId]: { parts: [] } }, timerMs: null });
    h.say(screen, { type: "endMatch", reason: "stopped" });
    expect(h.messages(ada.phone)).toHaveLength(before);
  });

  test("a phone's action reaches the Screen with its Seat id, only while a Match runs and the Screen is there", () => {
    const { h, screen, code, ada } = playing();
    h.say(ada.phone, { type: "action", action: { type: "write", text: "hi" } });
    expect(h.last(screen)).toEqual({ type: "action", seatId: ada.seatId, action: { type: "write", text: "hi" } });

    // The Screen away: dropped, not kept for later.
    h.rooms.disconnected(screen);
    h.say(ada.phone, { type: "action", action: { type: "late" } });
    const back = h.connect("screen");
    h.say(back, { type: "resumeRoom", v: 2, code, hostToken: (h.messages(screen)[0]!["hostToken"] as string) });
    expect(h.messages(back).some((m) => m.type === "action")).toBe(false);

    // No Match: dropped.
    h.say(back, { type: "endMatch", reason: "stopped" });
    h.say(ada.phone, { type: "action", action: { type: "after" } });
    expect(h.messages(back).some((m) => m.type === "action")).toBe(false);
  });
});

describe("a Match's end, reported for counting plays", () => {
  /** A Room of three Seats whose Screen is at 10.0.0.9, reporting each Match's end into `reported`. */
  function reporting(onMatchEnd?: (ended: EndedMatch) => void) {
    const reported: EndedMatch[] = [];
    const h = harness(undefined, undefined, onMatchEnd ?? ((ended) => reported.push(ended)));
    const room = h.openRoom("10.0.0.9");
    const ada = h.join(room.code, "Ada");
    h.join(room.code, "Ben");
    h.join(room.code, "Cy");
    return { h, ...room, ada, reported };
  }

  test("with the gameId the Room recorded at its start, the reason, the Seats in the Room, its length by the server's clock, and the Screen's address", () => {
    const { h, screen, reported } = reporting();
    h.say(screen, { type: "startMatch", match: MATCH });
    h.clock.advance(45_000);
    h.say(screen, { type: "endMatch", reason: "finished" });
    expect(reported).toEqual([{ gameId: "sum-it-up", reason: "finished", seats: 3, lengthMs: 45_000, screenAddress: "10.0.0.9" }]);
  });

  test("a second startMatch during a Match replaces it: the length counts from the second, with its gameId", () => {
    const { h, screen, reported } = reporting();
    h.say(screen, { type: "startMatch", match: MATCH });
    h.clock.advance(40_000);
    h.say(screen, { type: "startMatch", match: { ...MATCH, gameId: "allotments", title: "Allotments" } });
    h.clock.advance(10_000);
    h.say(screen, { type: "endMatch", reason: "finished" });
    expect(reported).toEqual([expect.objectContaining({ gameId: "allotments", lengthMs: 10_000 })]);
  });

  test("the Seats are counted when it ends, not when it started", () => {
    const { h, screen, ada, reported } = reporting();
    h.say(screen, { type: "startMatch", match: MATCH });
    h.say(ada.phone, { type: "leave" });
    h.say(screen, { type: "endMatch", reason: "tooFewPlayers" });
    expect(reported).toEqual([expect.objectContaining({ reason: "tooFewPlayers", seats: 2 })]);
  });

  test("an endMatch with no Match running reports nothing", () => {
    const { h, screen, reported } = reporting();
    h.say(screen, { type: "endMatch", reason: "finished" });
    expect(reported).toEqual([]);
  });

  test("if counting throws, the Room is back in the Lobby all the same and goes on", () => {
    const { h, screen, code, ada } = reporting(() => {
      throw new Error("the database is gone");
    });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    h.say(screen, { type: "startMatch", match: MATCH });
    h.say(screen, { type: "endMatch", reason: "finished" });
    expect(logged.mock.calls).toEqual([["Counting a play failed: the database is gone"]]);
    logged.mockRestore();
    expect(h.lastRoom(ada.phone)).toMatchObject({ match: null, lastMatch: { reason: "finished" } });
    h.say(screen, { type: "startMatch", match: MATCH });
    expect(h.lastRoom(h.join(code, "Dee").phone).match).toEqual(MATCH);
  });
});

describe("limits", () => {
  test(`a phone may send ${PHONE_MESSAGES_PER_SECOND} messages a second: then tooFast once, and closed at ${CLOSE_AT_TIMES_THE_LIMIT} times that`, () => {
    const { h, screen, ada } = (() => {
      const h = harness();
      const room = h.openRoom();
      const ada = h.join(room.code, "Ada");
      h.say(room.screen, { type: "startMatch", match: MATCH });
      h.clock.advance(1_000);
      return { h, screen: room.screen, ada };
    })();
    for (let i = 0; i < PHONE_MESSAGES_PER_SECOND; i++) h.say(ada.phone, { type: "action", action: { n: i } });
    expect(h.messages(screen).filter((m) => m.type === "action")).toHaveLength(PHONE_MESSAGES_PER_SECOND);
    h.say(ada.phone, { type: "action", action: { n: "one too many" } });
    expect(h.messages(screen).filter((m) => m.type === "action")).toHaveLength(PHONE_MESSAGES_PER_SECOND);
    expect(h.last(ada.phone)).toEqual({ type: "refused", reason: "tooFast" });
    // A bad message counts too.
    h.rooms.received(ada.phone, { ok: false, refusal: "badMessage" });
    expect(h.messages(ada.phone).filter((m) => m.type === "refused")).toHaveLength(1);
    // 22 sent so far this second; the socket closes on exactly the 40th.
    for (let sent = 22; sent < PHONE_MESSAGES_PER_SECOND * CLOSE_AT_TIMES_THE_LIMIT - 1; sent++) h.say(ada.phone, { type: "action", action: {} });
    expect(h.closed.has(ada.phone)).toBe(false);
    h.say(ada.phone, { type: "action", action: {} });
    expect(h.closed.has(ada.phone)).toBe(true);
    // Closed like a dropped phone: the Seat waits for it to come back.
    expect(h.lastRoom(screen).seats[0]).toMatchObject({ connected: false });
  });

  test("the next second starts the count again", () => {
    const h = harness();
    const { screen, code } = h.openRoom();
    const ada = h.join(code, "Ada");
    h.say(screen, { type: "startMatch", match: MATCH });
    h.clock.advance(1_000);
    for (let i = 0; i <= PHONE_MESSAGES_PER_SECOND; i++) h.say(ada.phone, { type: "action", action: {} });
    expect(h.last(ada.phone)).toEqual({ type: "refused", reason: "tooFast" });
    h.clock.advance(1_000);
    h.say(ada.phone, { type: "action", action: { n: "fresh" } });
    expect(h.last(screen)).toEqual({ type: "action", seatId: ada.seatId, action: { n: "fresh" } });
  });

  test(`the Screen may send ${SCREEN_MESSAGES_PER_SECOND} messages a second`, () => {
    const h = harness();
    const { screen, code } = h.openRoom();
    const ada = h.join(code, "Ada");
    h.say(screen, { type: "startMatch", match: MATCH });
    h.clock.advance(1_000);
    for (let i = 0; i < SCREEN_MESSAGES_PER_SECOND; i++) h.say(screen, { type: "views", views: { [ada.seatId]: { n: i } }, timerMs: null });
    expect(h.last(ada.phone)).toEqual({ type: "view", view: { n: SCREEN_MESSAGES_PER_SECOND - 1 }, timerMs: null });
    h.say(screen, { type: "views", views: { [ada.seatId]: { n: "too many" } }, timerMs: null });
    expect(h.last(screen)).toEqual({ type: "refused", reason: "tooFast" });
    expect(h.last(ada.phone)).toMatchObject({ view: { n: SCREEN_MESSAGES_PER_SECOND - 1 } });
    // 101 sent so far this second; the socket closes on exactly the 200th.
    for (let sent = 101; sent < SCREEN_MESSAGES_PER_SECOND * CLOSE_AT_TIMES_THE_LIMIT - 1; sent++) h.say(screen, { type: "views", views: {}, timerMs: null });
    expect(h.closed.has(screen)).toBe(false);
    h.say(screen, { type: "views", views: {}, timerMs: null });
    expect(h.closed.has(screen)).toBe(true);
    expect(h.lastRoom(ada.phone).screenConnected).toBe(false);
  });

  test("16 phones from one address (one Wi-Fi) all join within a second, and all rejoin at once after a blip", () => {
    const h = harness();
    const { screen, code } = h.openRoom();
    const phones = Array.from({ length: 16 }, (_, i) => h.join(code, `P${i}`, "192.168.1.1"));
    expect(phones.every((p) => p.seatId !== undefined)).toBe(true);
    for (const p of phones) h.rooms.disconnected(p.phone);
    const back = phones.map((p) => h.rejoin(code, p.seatToken, "192.168.1.1"));
    expect(back.every((b) => h.messages(b)[0]?.type === "seated")).toBe(true);
    expect(h.lastRoom(screen).seats.every((s) => s.connected)).toBe(true);
  });

  test(`${FAILED_TRIES_PER_MINUTE} wrong guesses a minute per address; then every try is refused with tooFast, a right one too, until the minute slides`, () => {
    const h = harness();
    const { code } = h.openRoom();
    const ada = h.join(code, "Ada", "10.9.9.9");
    const guesser = "203.0.113.5";
    // Wrong codes, wrong Seat tokens and wrong host tokens all count.
    for (let i = 0; i < FAILED_TRIES_PER_MINUTE; i++) {
      if (i % 3 === 0) expect(h.messages(h.join("ZZZZ", "G", guesser).phone)).toEqual([{ type: "refused", reason: "noSuchRoom" }]);
      else if (i % 3 === 1) expect(h.messages(h.rejoin(code, "1".repeat(32), guesser))).toEqual([{ type: "refused", reason: "badToken" }]);
      else {
        const screen = h.connect("screen", guesser);
        h.say(screen, { type: "resumeRoom", v: 2, code, hostToken: "2".repeat(32) });
        expect(h.messages(screen)).toEqual([{ type: "refused", reason: "badToken" }]);
      }
      h.clock.advance(1_000);
    }
    const thirtyFirst = h.join("ZZZZ", "G", guesser).phone;
    expect(h.messages(thirtyFirst)).toEqual([{ type: "refused", reason: "tooFast" }]);
    expect(h.closed.has(thirtyFirst)).toBe(true);
    // A right code from the same address is refused too, until the first guess is a minute old.
    expect(h.messages(h.join(code, "Real", guesser).phone)).toEqual([{ type: "refused", reason: "tooFast" }]);
    expect(h.messages(h.rejoin(code, ada.seatToken, guesser))).toEqual([{ type: "refused", reason: "tooFast" }]);
    h.clock.advance(60_000 - FAILED_TRIES_PER_MINUTE * 1_000);
    expect(h.join(code, "Real", guesser).seatId).toBeDefined();
    // Another address was never affected.
    expect(h.join(code, "Elsewhere", "203.0.113.6").seatId).toBeDefined();
  });

  test(`one address may open ${ROOMS_OPENED_PER_MINUTE} Rooms a minute; the next is refused with tooFast and closed`, () => {
    const h = harness();
    for (let i = 0; i < ROOMS_OPENED_PER_MINUTE; i++) expect(h.openRoom("198.51.100.1").code).toMatch(/^[A-Z]{4}$/);
    const screen = h.connect("screen", "198.51.100.1");
    h.say(screen, { type: "openRoom", v: 2 });
    expect(h.messages(screen)).toEqual([{ type: "refused", reason: "tooFast" }]);
    expect(h.closed.has(screen)).toBe(true);
    h.clock.advance(60_000);
    expect(h.openRoom("198.51.100.1").code).toMatch(/^[A-Z]{4}$/);
  });

  test("IPv4 addresses are each their own, however close, and so is one written inside an IPv6 address", () => {
    const h = harness();
    for (let i = 0; i < ROOMS_OPENED_PER_MINUTE; i++) expect(h.openRoom("198.51.100.1").code).toMatch(/^[A-Z]{4}$/);
    expect(h.openRoom("198.51.100.2").code).toMatch(/^[A-Z]{4}$/);
    expect(h.openRoom("::ffff:198.51.100.3").code).toMatch(/^[A-Z]{4}$/);
    expect(h.openRoom("::ffff:198.51.100.4").code).toMatch(/^[A-Z]{4}$/);
  });

  test(`at most ${MAX_OPEN_ROOMS_PER_ADDRESS} Rooms opened from one address open at once: the next is refused with tooManyRoomsHere and closed`, () => {
    const h = harness();
    for (let i = 0; i < MAX_OPEN_ROOMS_PER_ADDRESS; i++) {
      expect(h.openRoom("198.51.100.9").code).toMatch(/^[A-Z]{4}$/);
      // Past the per-minute limit, which is tested on its own.
      h.clock.advance(60_000 / ROOMS_OPENED_PER_MINUTE + 1);
      for (let tick = 0; tick < 5; tick++) h.clock.advance(12_000);
    }
    const screen = h.connect("screen", "198.51.100.9");
    h.say(screen, { type: "openRoom", v: 2 });
    expect(h.messages(screen)).toEqual([{ type: "refused", reason: "tooManyRoomsHere" }]);
    expect(h.closed.has(screen)).toBe(true);
    expect(h.openRoom("198.51.100.10").code).toMatch(/^[A-Z]{4}$/);
  });

  test(`at most ${DEFAULT_MAX_ROOMS} Rooms open at once unless set: the next openRoom is refused with tooManyRooms and closed`, () => {
    const h = harness(undefined, 3);
    const rooms = [h.openRoom("10.0.0.1"), h.openRoom("10.0.0.2"), h.openRoom("10.0.0.3")];
    const screen = h.connect("screen", "10.0.0.4");
    h.say(screen, { type: "openRoom", v: 2 });
    expect(h.messages(screen)).toEqual([{ type: "refused", reason: "tooManyRooms" }]);
    expect(h.closed.has(screen)).toBe(true);
    h.say(rooms[0]!.screen, { type: "closeRoom" });
    expect(h.openRoom("10.0.0.4").code).toMatch(/^[A-Z]{4}$/);
  });

  test(`a socket that sends no first message within ${FIRST_MESSAGE_MS / 1000} seconds is closed`, () => {
    const h = harness();
    const idle = h.connect("phone");
    const slow = h.connect("screen");
    h.clock.advance(FIRST_MESSAGE_MS - 1);
    h.say(slow, { type: "openRoom", v: 2 });
    h.clock.advance(1);
    expect(h.closed.has(idle)).toBe(true);
    expect(h.messages(idle)).toEqual([]);
    expect(h.closed.has(slow)).toBe(false);
  });

  test(`a View over ${MAX_VIEW_BYTES / 1024} KB is refused with badMessage to the Screen, and neither sent nor kept; the others in the message go through`, () => {
    const h = harness();
    const { screen, code } = h.openRoom();
    const ada = h.join(code, "Ada");
    const ben = h.join(code, "Ben");
    h.say(screen, { type: "startMatch", match: MATCH });
    h.say(screen, { type: "views", views: { [ada.seatId]: { pad: "x".repeat(MAX_VIEW_BYTES) }, [ben.seatId]: { ok: true } }, timerMs: null });
    expect(h.last(screen)).toEqual({ type: "refused", reason: "badMessage" });
    expect(h.messages(ada.phone).some((m) => m.type === "view")).toBe(false);
    expect(h.last(ben.phone)).toEqual({ type: "view", view: { ok: true }, timerMs: null });
    h.rooms.disconnected(ada.phone);
    expect(h.messages(h.rejoin(code, ada.seatToken)).some((m) => m.type === "view")).toBe(false);
  });

  test("an Action over 64 KB is refused with badMessage to its phone and never reaches the Screen; the Seat stays and its next Action goes through", () => {
    expect(MAX_ACTION_BYTES).toBe(64 * 1024);
    const h = harness();
    const { screen, code } = h.openRoom();
    const ada = h.join(code, "Ada");
    h.say(screen, { type: "startMatch", match: MATCH });
    // {"pad":"xxx...x"} with 64 KB of x: just over, by the ten bytes around it.
    h.say(ada.phone, { type: "action", action: { pad: "x".repeat(64 * 1024) } });
    expect(h.messages(screen).some((m) => m.type === "action")).toBe(false);
    expect(h.last(ada.phone)).toEqual({ type: "refused", reason: "badMessage" });
    expect(h.closed.has(ada.phone)).toBe(false);
    expect(h.lastRoom(screen).seats).toEqual([{ id: ada.seatId, number: 1, name: "Ada", connected: true }]);
    h.say(ada.phone, { type: "action", action: { type: "tap" } });
    expect(h.last(screen)).toEqual({ type: "action", seatId: ada.seatId, action: { type: "tap" } });
  });

  test("an Action is measured as a View is, in UTF-8 bytes of its JSON: exactly 64 KB goes through, and 64 KB of two-byte letters doesn't", () => {
    const h = harness();
    const { screen, code } = h.openRoom();
    const ada = h.join(code, "Ada");
    h.say(screen, { type: "startMatch", match: MATCH });
    const exactly = { pad: "x".repeat(64 * 1024 - '{"pad":""}'.length) };
    h.say(ada.phone, { type: "action", action: exactly });
    expect(h.last(screen)).toEqual({ type: "action", seatId: ada.seatId, action: exactly });
    // 40,000 characters, 80,000 bytes.
    h.say(ada.phone, { type: "action", action: { pad: "é".repeat(40_000) } });
    expect(h.messages(screen).filter((m) => m.type === "action")).toHaveLength(1);
    expect(h.last(ada.phone)).toEqual({ type: "refused", reason: "badMessage" });
  });

  test("the largest Drawing a drawing pad may send still fits in an Action", () => {
    // Every stroke and every point the Kit allows, each number as long as it can be written.
    const strokes = Array.from({ length: MAX_STROKES }, () => ({ color: "#ffffff", width: 1000, points: Array((MAX_DRAWING_POINTS / MAX_STROKES) * 2).fill(1000) as number[] }));
    const drawing = { strokes };
    expect(checkDrawing(drawing).ok).toBe(true);
    expect(checkDrawing({ strokes: [...strokes, strokes[0]] }).ok).toBe(false);
    const h = harness();
    const { screen, code } = h.openRoom();
    const ada = h.join(code, "Ada");
    h.say(screen, { type: "startMatch", match: MATCH });
    const action = { type: "submitDrawing", drawing };
    h.say(ada.phone, { type: "action", action });
    expect(h.last(screen)).toEqual({ type: "action", seatId: ada.seatId, action });
  });
});

describe("races", () => {
  test("a phone rejoining while its old socket is still open: the old one is closed, and its late close changes nothing", () => {
    const h = harness();
    const { screen, code } = h.openRoom();
    const ada = h.join(code, "Ada");
    const fresh = h.rejoin(code, ada.seatToken);
    expect(h.last(ada.phone)).toEqual({ type: "closed", reason: "replaced" });
    expect(h.closed.has(ada.phone)).toBe(true);
    expect(h.messages(fresh)[0]).toMatchObject({ type: "seated", seatId: ada.seatId });
    h.rooms.disconnected(ada.phone);
    expect(h.lastRoom(screen).seats).toEqual([{ id: ada.seatId, number: 1, name: "Ada", connected: true }]);
    h.clock.advance(SEAT_GRACE_MS * 2);
    expect(h.lastRoom(screen).seats).toHaveLength(1);
  });

  test("a Seat removed while its phone is reconnecting: the rejoin is refused, and the removed Seat's countdown never fires", () => {
    const h = harness();
    const { screen, code } = h.openRoom();
    const ada = h.join(code, "Ada");
    h.rooms.disconnected(ada.phone);
    h.say(screen, { type: "removeSeat", seatId: ada.seatId });
    const roomsSent = h.messages(screen).length;
    const back = h.rejoin(code, ada.seatToken);
    expect(h.messages(back)).toEqual([{ type: "refused", reason: "badToken" }]);
    h.clock.advance(SEAT_GRACE_MS * 2);
    expect(h.messages(screen)).toHaveLength(roomsSent);
  });

  test("the Screen resuming while phones are mid-reconnect: each phone that comes back gets its View, and the Screen sees it back", () => {
    const h = harness();
    const { screen, code, hostToken } = h.openRoom();
    const ada = h.join(code, "Ada");
    const ben = h.join(code, "Ben");
    h.say(screen, { type: "startMatch", match: MATCH });
    h.say(screen, { type: "views", views: { [ada.seatId]: { v: "ada" }, [ben.seatId]: { v: "ben" } }, timerMs: null });
    h.rooms.disconnected(screen);
    h.rooms.disconnected(ada.phone);
    h.rooms.disconnected(ben.phone);
    const adaBack = h.rejoin(code, ada.seatToken);
    const newScreen = h.connect("screen");
    h.say(newScreen, { type: "resumeRoom", v: 2, code, hostToken });
    const benBack = h.rejoin(code, ben.seatToken);
    expect(h.last(adaBack)).toEqual({ type: "room", room: expect.objectContaining({ screenConnected: true }) });
    expect(h.messages(adaBack)).toContainEqual({ type: "view", view: { v: "ada" }, timerMs: null });
    expect(h.messages(benBack)).toContainEqual({ type: "view", view: { v: "ben" }, timerMs: null });
    expect(h.lastRoom(newScreen).seats.map((s) => s.connected)).toEqual([true, true]);
  });

  test("views arriving for a Seat that just left are dropped", () => {
    const h = harness();
    const { screen, code } = h.openRoom();
    const ada = h.join(code, "Ada");
    const ben = h.join(code, "Ben");
    h.say(screen, { type: "startMatch", match: MATCH });
    h.say(ada.phone, { type: "leave" });
    h.say(screen, { type: "views", views: { [ada.seatId]: { v: "too late" }, [ben.seatId]: { v: "ben" } }, timerMs: null });
    expect(h.messages(ada.phone).some((m) => m.type === "view")).toBe(false);
    expect(h.last(ben.phone)).toEqual({ type: "view", view: { v: "ben" }, timerMs: null });
  });

  test("a replaced Screen socket closing late changes nothing", () => {
    const h = harness();
    const { screen, code, hostToken } = h.openRoom();
    const ada = h.join(code, "Ada");
    const newer = h.connect("screen");
    h.say(newer, { type: "resumeRoom", v: 2, code, hostToken });
    expect(h.last(screen)).toEqual({ type: "closed", reason: "replaced" });
    expect(h.closed.has(screen)).toBe(true);
    h.rooms.disconnected(screen);
    expect(h.lastRoom(ada.phone).screenConnected).toBe(true);
    h.clock.advance(SCREEN_GRACE_MS * 2);
    expect(h.closed.has(ada.phone)).toBe(false);
  });

  test("a closed Room cancels every timer, and messages from closed or unknown sockets change nothing", () => {
    const h = harness();
    const { screen, code } = h.openRoom();
    const ada = h.join(code, "Ada");
    const ben = h.join(code, "Ben");
    h.rooms.disconnected(ada.phone);
    expect(h.clock.pending()).toBe(1);
    h.say(screen, { type: "closeRoom" });
    expect(h.clock.pending()).toBe(0);
    h.say(ben.phone, { type: "leave" });
    h.rooms.received("never-seen", { ok: true, message: { type: "leave" } });
    h.rooms.disconnected("never-seen");
    expect(h.last(ben.phone)).toEqual({ type: "closed", reason: "hostClosed" });
  });
});

describe("a Seat's number", () => {
  const numbers = (room: Room) => Object.fromEntries(room.seats.map((seat) => [seat.name, (seat as { number?: number }).number]));

  test("Players are numbered from 1 in the order they join, and keep their number while they have their Seat", () => {
    const h = harness();
    const { screen, code } = h.openRoom();
    const ada = h.join(code, "Ada");
    h.join(code, "Ben");
    expect(numbers(h.lastRoom(screen))).toEqual({ Ada: 1, Ben: 2 });
    // Away and back, on a new socket: the same Seat, the same number.
    h.rooms.disconnected(ada.phone);
    const back = h.rejoin(code, ada.seatToken);
    expect(numbers(h.lastRoom(back))).toEqual({ Ada: 1, Ben: 2 });
  });

  test("a newcomer takes the lowest number no Seat in the Room holds, so no two Players share one and none passes 16, however many came and went", () => {
    const h = harness();
    const { screen, code } = h.openRoom();
    const first = Array.from({ length: MAX_SEATS }, (_, index) => h.join(code, `P${index + 1}`, `10.0.1.${index}`));
    h.say(first[2]!.phone, { type: "leave" });
    h.say(first[9]!.phone, { type: "leave" });
    const cy = h.join(code, "Cy", "10.0.2.1");
    const di = h.join(code, "Di", "10.0.2.2");
    // The Seats' ids go on counting (a Game and a reconnect know a Seat by its id): only the number is reused.
    expect([cy.seatId, di.seatId]).toEqual(["s17", "s18"]);
    const room = h.lastRoom(screen);
    expect(numbers(room)).toMatchObject({ P1: 1, P2: 2, P4: 4, P16: 16, Cy: 3, Di: 10 });
    expect(new Set(Object.values(numbers(room))).size).toBe(MAX_SEATS);
  });
});

describe("the chosen Game", () => {
  test("a new Room has none; once the Screen says which, everyone in the Room is told its title", () => {
    const h = harness();
    const { screen, code } = h.openRoom();
    const ada = h.join(code, "Ada");
    expect(h.lastRoom(ada.phone).chosen).toBeNull();
    h.say(screen, { type: "chooseGame", title: "Sum It Up" });
    expect(h.lastRoom(ada.phone).chosen).toBe("Sum It Up");
    expect(h.lastRoom(screen).chosen).toBe("Sum It Up");
  });

  test("a Player who joins later, and a phone that reconnects, are told it too", () => {
    const h = harness();
    const { screen, code } = h.openRoom();
    const ada = h.join(code, "Ada");
    h.say(screen, { type: "chooseGame", title: "Allotments" });
    const ben = h.join(code, "Ben");
    expect(h.lastRoom(ben.phone).chosen).toBe("Allotments");
    h.rooms.disconnected(ada.phone);
    const back = h.rejoin(code, ada.seatToken);
    expect(h.last(back)).toMatchObject({ type: "seated", room: { chosen: "Allotments" } });
  });

  test("the Screen can choose another, or none", () => {
    const h = harness();
    const { screen, code } = h.openRoom();
    const ada = h.join(code, "Ada");
    h.say(screen, { type: "chooseGame", title: "Allotments" });
    h.say(screen, { type: "chooseGame", title: "Scribble Pick" });
    expect(h.lastRoom(ada.phone).chosen).toBe("Scribble Pick");
    h.say(screen, { type: "chooseGame", title: null });
    expect(h.lastRoom(ada.phone).chosen).toBeNull();
  });

  test("saying the same Game again tells nobody anything new", () => {
    const h = harness();
    const { screen, code } = h.openRoom();
    const ada = h.join(code, "Ada");
    h.say(screen, { type: "chooseGame", title: "Allotments" });
    const before = h.messages(ada.phone).length;
    h.say(screen, { type: "chooseGame", title: "Allotments" });
    expect(h.messages(ada.phone)).toHaveLength(before);
  });

  test("it is still the chosen Game after a Match of it, for the Lobby everyone comes back to", () => {
    const h = harness();
    const { screen, code } = h.openRoom();
    const ada = h.join(code, "Ada");
    h.say(screen, { type: "chooseGame", title: "Sum It Up" });
    h.say(screen, { type: "startMatch", match: MATCH });
    h.say(screen, { type: "endMatch", reason: "finished" });
    expect(h.lastRoom(ada.phone)).toMatchObject({ match: null, chosen: "Sum It Up" });
  });

  test("it is chosen in the Lobby only: said during a Match, it changes nothing and nobody is told", () => {
    const h = harness();
    const { screen, code } = h.openRoom();
    const ada = h.join(code, "Ada");
    h.say(screen, { type: "chooseGame", title: "Sum It Up" });
    h.say(screen, { type: "startMatch", match: MATCH });
    const before = h.messages(ada.phone).length;
    h.say(screen, { type: "chooseGame", title: "Allotments" });
    h.say(screen, { type: "chooseGame", title: null });
    expect(h.messages(ada.phone)).toHaveLength(before);
    h.say(screen, { type: "endMatch", reason: "finished" });
    expect(h.lastRoom(ada.phone).chosen).toBe("Sum It Up");
    // Back in the Lobby, with the last Match's result on show, it can be chosen again.
    h.say(screen, { type: "chooseGame", title: "Allotments" });
    expect(h.lastRoom(ada.phone).chosen).toBe("Allotments");
  });

  test("a phone can't choose: the message is the Screen's alone, and the Room stays as it was", () => {
    const h = harness();
    const { screen, code } = h.openRoom();
    const ada = h.join(code, "Ada");
    h.say(screen, { type: "chooseGame", title: "Allotments" });
    // Even past the transport's check (which refuses it by its schema), the rooms layer ignores it.
    h.rooms.received(ada.phone, { ok: true, message: { type: "chooseGame", title: "Mine" } as never });
    expect(h.lastRoom(screen).chosen).toBe("Allotments");
    expect(h.lastRoom(ada.phone).chosen).toBe("Allotments");
  });

  test("it goes with its Room: a Room closed and its code given out again starts with none", () => {
    const bytes = [0, 0, 0, 0, 0, 0, 0, 0];
    let tokens = 0;
    const h = harness((size) => (size === 4 ? Buffer.from(bytes.splice(0, 4)) : Buffer.alloc(size, ++tokens)));
    const first = h.openRoom();
    h.say(first.screen, { type: "chooseGame", title: "Allotments" });
    h.say(first.screen, { type: "closeRoom" });
    const second = h.openRoom();
    expect(second.code).toBe(first.code);
    expect(h.lastRoom(second.screen).chosen).toBeNull();
  });
});
