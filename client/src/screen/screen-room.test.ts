// The Screen's side of a Room, from the outside: what it sends the server while a Match runs, and
// what it tells the Host when the Room can't be opened.
//
// Nothing of the Screen's own is replaced. The test stands in for the browser around it: the site's
// HTTP (`fetch`), the socket to the server (`WebSocket`), and the Game frame's iframe, which here
// runs the real Engine with a small Game, the way the frame's worker does.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { resumeMatch, startMatch, type AnyGame, type Begun, type Match } from "@boilergames/sdk/v1/engine";
import { defineGame } from "@boilergames/sdk/v1";
import type { Room } from "@boilergames/protocol";
import { ScreenRoom } from "./screen-room.js";

// ---------------------------------------------------------------------------------------------
// A small Game. Each Player has a count only their own phone shows, and four buttons:
// "Count" changes the tapper's View and nothing else, "Restart" and "Stop" change only the timer,
// and "Count and restart" changes the tapper's View and the timer.

interface State {
  readonly counts: Readonly<Record<string, number>>;
}
type Action = { readonly type: "count" } | { readonly type: "restart" } | { readonly type: "stop" } | { readonly type: "countAndRestart" };

const game: AnyGame = defineGame<State, Action>({
  about: { title: "Counts", players: { min: 2, max: 4 } },
  start: (ctx) => ({ state: { counts: Object.fromEntries(ctx.players.map((p) => [p.id, 0])) }, timer: 30_000 }),
  onAction(state, player, action) {
    const counted = { counts: { ...state.counts, [player.id]: (state.counts[player.id] ?? 0) + 1 } };
    switch (action.type) {
      case "count":
        return { state: counted };
      case "restart":
        return { state, timer: 45_000 };
      case "stop":
        return { state, timer: null };
      case "countAndRestart":
        return { state: counted, timer: 45_000 };
    }
  },
  onTimer: (state) => ({ state }),
  onLeave: (state) => ({ state }),
  screen: () => ({ parts: [{ kind: "timer" }] }),
  controller: (state, player) => ({
    parts: [
      { kind: "text", text: `You have ${state.counts[player.id] ?? 0}` },
      { kind: "button", label: "Count", action: { type: "count" } },
      { kind: "button", label: "Restart", action: { type: "restart" } },
      { kind: "button", label: "Stop", action: { type: "stop" } },
      { kind: "button", label: "Count and restart", action: { type: "countAndRestart" } },
    ],
  }),
});

/** What a phone with `count` shows, as the Game above draws it. */
const phoneView = (count: number) => game.controller({ counts: { p: count } }, { id: "p", name: "" }, []);

// ---------------------------------------------------------------------------------------------
// The browser around the Screen.

type Listener = (event: { readonly data?: unknown; readonly source?: unknown }) => void;

/** The socket to the server: the test opens it, speaks as the server, and reads what was sent. */
class FakeSocket {
  static readonly OPEN = 1;
  static latest: FakeSocket;
  /** Every socket the page opened since the test began, oldest first. */
  static all: FakeSocket[] = [];
  readyState = 0;
  readonly sent: Record<string, unknown>[] = [];
  readonly #listeners = new Map<string, Listener[]>();

  constructor() {
    FakeSocket.latest = this;
    FakeSocket.all.push(this);
  }
  addEventListener(type: string, listener: Listener): void {
    this.#listeners.set(type, [...(this.#listeners.get(type) ?? []), listener]);
  }
  send(text: string): void {
    this.sent.push(JSON.parse(text) as Record<string, unknown>);
  }
  close(): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    for (const listener of this.#listeners.get("close") ?? []) listener({});
  }
  open(): void {
    this.readyState = FakeSocket.OPEN;
    for (const listener of this.#listeners.get("open") ?? []) listener({});
  }
  /** The server says something. */
  say(message: unknown): void {
    for (const listener of this.#listeners.get("message") ?? []) listener({ data: JSON.stringify(message) });
  }
}

/** The page's `message` listeners: how the Game frame's replies come back. */
let pageListeners: Listener[] = [];

/** Every message the page gave the Game frame, oldest first: all a Game can ever be told. */
let toFrame: unknown[] = [];

/** The Game frame's iframe: says `ready`, then answers each message as the frame's worker does. */
function fakeIframe(): unknown {
  let match: Match | undefined;
  const reply = (data: unknown) => queueMicrotask(() => pageListeners.forEach((listener) => listener({ data, source: contentWindow })));
  const result = (outcome: ReturnType<Match["act"]> | undefined) => (match === undefined || outcome === undefined ? { type: "couldNotStart", why: "no Match" } : { type: "result", outcome, views: match.views(), snapshot: match.snapshot() });
  const begin = (begun: Begun) => {
    if (!begun.ok) return { type: "couldNotStart", why: begun.why };
    match = begun.match;
    return result(begun.outcome);
  };
  const contentWindow = {
    postMessage(m: { type: string; players?: unknown; seed?: number; snapshot?: unknown; playerId?: string; action?: unknown }): void {
      toFrame.push(m);
      if (m.type === "start" || m.type === "resume") reply({ type: "emptied" });
      if (m.type === "start") reply(begin(startMatch(game, { players: m.players, seed: m.seed ?? 0 })));
      else if (m.type === "resume") reply(begin(resumeMatch(game, m.snapshot)));
      else if (m.type === "act") reply(result(match?.act(m.playerId ?? "", m.action)));
      else if (m.type === "timerFired") reply(result(match?.timerFired()));
      else if (m.type === "setPlayers") reply(result(match?.setPlayers(m.players)));
    },
  };
  reply({ type: "ready" });
  return { contentWindow, setAttribute() {}, remove() {} };
}

const listing = { id: "counts", title: "Counts", players: { min: 2, max: 4 }, madeBy: "Official", description: "Count things." };
/** The same Game as the Library's list (/api/library) gives it: `playId` is what a Match is started with. */
const inLibrary = { id: "counts", playId: "counts", title: "Counts", players: { min: 2, max: 4 }, description: "Count things.", creator: null, madeBy: "Official", publishedAt: null, votes: 0, plays: 3 };

beforeEach(() => {
  // Only the clock is held still, so a timer's milliseconds left are exact.
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  pageListeners = [];
  toFrame = [];
  FakeSocket.all = [];
  vi.stubGlobal("location", { href: "http://localhost:3000/screen", protocol: "http:" });
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("window", { addEventListener: (_type: string, listener: Listener) => pageListeners.push(listener), removeEventListener() {} });
  vi.stubGlobal("document", { createElement: fakeIframe });
  vi.stubGlobal("fetch", (url: string) => {
    const body = url === "/api/config" ? { frameUrl: "http://localhost:3001/v1/" } : url === "/api/library" ? [inLibrary] : "the Game's code";
    return Promise.resolve({ ok: true, json: () => Promise.resolve(body), text: () => Promise.resolve(body) });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Lets everything that is waiting on a promise or a frame reply happen. */
async function settle(): Promise<void> {
  for (let i = 0; i < 50; i++) await Promise.resolve();
}

/** A Screen with Ada and Ben in its Room and a Match of Counts running; `socket.sent` starts empty. */
async function playing(): Promise<{ socket: FakeSocket; tap: (seatId: string, type: Action["type"]) => Promise<void> }> {
  const screen = new ScreenRoom({ append() {} } as unknown as HTMLElement);
  await screen.begin();
  const socket = FakeSocket.latest;
  socket.open();
  const room: Room = { code: "ABCD", seats: [{ id: "a", number: 1, name: "Ada", connected: true }, { id: "b", number: 2, name: "Ben", connected: true }], screenConnected: true, match: null, lastMatch: null, chosen: null };
  socket.say({ type: "roomOpened", hostToken: "host-token-0123456789", room });
  await screen.startMatch("counts");
  await settle();
  expect(screen.state.phase).toBe("match");
  socket.sent.length = 0;
  return {
    socket,
    async tap(seatId, type) {
      socket.say({ type: "action", seatId, action: { type } });
      await settle();
    },
  };
}

test("a Game is told each Player's id and name and nothing else: no Seat colour reaches it", async () => {
  const { tap } = await playing();
  await tap("a", "count");
  const start = toFrame.find((message) => (message as { type: string }).type === "start") as { players: unknown };
  expect(start.players).toEqual([{ id: "a", name: "Ada" }, { id: "b", name: "Ben" }]);
  // Nor anywhere else in what the frame was given: not the word, not the variables' name, not a colour.
  expect(JSON.stringify(toFrame)).not.toMatch(/colou?r|site-seat|#[0-9a-f]{6}/i);
});

test("a Step that restarts the timer and changes no View sends every phone its View with the new time", async () => {
  const { socket, tap } = await playing();
  await tap("a", "restart");
  expect(socket.sent).toEqual([{ type: "views", views: { a: phoneView(0), b: phoneView(0) }, timerMs: 45_000 }]);
});

test("a Step that restarts the timer and changes one phone's View still sends the others theirs", async () => {
  const { socket, tap } = await playing();
  await tap("a", "countAndRestart");
  expect(socket.sent).toEqual([{ type: "views", views: { a: phoneView(1), b: phoneView(0) }, timerMs: 45_000 }]);
});

test("a Step that stops the timer and changes no View tells every phone it has stopped", async () => {
  const { socket, tap } = await playing();
  await tap("b", "stop");
  expect(socket.sent).toEqual([{ type: "views", views: { a: phoneView(0), b: phoneView(0) }, timerMs: null }]);
});

test("a Step that changes one phone's View and not the timer sends only that View", async () => {
  const { socket, tap } = await playing();
  vi.setSystemTime(Date.now() + 10_000);
  await tap("a", "count");
  expect(socket.sent).toEqual([{ type: "views", views: { a: phoneView(1) }, timerMs: 20_000 }]);
});

test("a Step that changes neither a View nor the timer sends nothing", async () => {
  const { socket, tap } = await playing();
  await tap("a", "stop");
  socket.sent.length = 0;
  // Stopping a timer that isn't running changes nothing anyone sees.
  await tap("a", "stop");
  expect(socket.sent).toEqual([]);
});

// ---------------------------------------------------------------------------------------------
// A reload in the middle of a Match: the page is new, what it saved in localStorage is not.

test("a reloaded Screen carries the Match's timer on: the phones are told the time left, and a second reload still has it", async () => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) });
  await playing();
  const seats = [{ id: "a", number: 1, name: "Ada", connected: true }, { id: "b", number: 2, name: "Ben", connected: true }];
  const room: Room = { code: "ABCD", seats, screenConnected: true, match: { gameId: "counts", title: "Counts", look: {} }, lastMatch: null, chosen: null };

  /** A new page takes the Room back; the server still has the Match. */
  async function reload(): Promise<{ screen: ScreenRoom; socket: FakeSocket }> {
    pageListeners = [];
    const screen = new ScreenRoom({ append() {} } as unknown as HTMLElement);
    await screen.begin();
    const socket = FakeSocket.latest;
    socket.open();
    expect(socket.sent).toEqual([{ type: "resumeRoom", v: 2, code: "ABCD", hostToken: "host-token-0123456789" }]);
    socket.sent.length = 0;
    socket.say({ type: "roomOpened", hostToken: "host-token-0123456789", room });
    await settle();
    return { screen, socket };
  }

  // The Game's timer was set to 30 seconds at the start; 10 have passed.
  const endsAt = Date.now() + 30_000;
  vi.setSystemTime(Date.now() + 10_000);
  const first = await reload();
  expect(first.socket.sent.filter((sent) => sent["type"] === "views")).toEqual([{ type: "views", views: { a: phoneView(0), b: phoneView(0) }, timerMs: 20_000 }]);
  expect(first.screen.state.match?.timerEndsAt).toBe(endsAt);
  first.screen.close();

  // No Step in between: the second page has only what the first one saved.
  vi.setSystemTime(Date.now() + 5_000);
  const second = await reload();
  expect(second.socket.sent.filter((sent) => sent["type"] === "views")).toEqual([{ type: "views", views: { a: phoneView(0), b: phoneView(0) }, timerMs: 15_000 }]);
  expect(second.screen.state.match?.timerEndsAt).toBe(endsAt);
});

// ---------------------------------------------------------------------------------------------
// Opening the Room: the site may not answer, or answer with an error.

const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** A site that answers as it should. */
function workingSite(path: string): Response {
  if (path === "/api/config") return answer({ frameUrl: "http://localhost:3001/v1/" });
  if (path === "/api/library") return answer([inLibrary]);
  return answer({ error: "notFound" }, 404);
}

function siteIs(site: (path: string) => Response | Promise<Response>): void {
  vi.stubGlobal("fetch", async (path: string) => site(path));
}

const newScreen = () => new ScreenRoom({} as HTMLElement);

const emptyRoom: Room = { code: "ABCD", seats: [], screenConnected: true, match: null, lastMatch: null, chosen: null };
const roomOpened = { type: "roomOpened", hostToken: "host-token-0123456789", room: emptyRoom };

describe("opening a Room", () => {
  test("a site that answers: the Room opens, with the Games to choose from and nothing to report", async () => {
    siteIs(workingSite);
    const screen = newScreen();
    await screen.begin();
    expect(FakeSocket.all).toHaveLength(1);
    const socket = FakeSocket.latest;
    socket.open();
    expect(socket.sent).toEqual([{ type: "openRoom", v: 2 }]);
    socket.say(roomOpened);
    expect(screen.state.phase).toBe("lobby");
    expect(screen.state.room?.code).toBe("ABCD");
    expect(screen.state.games).toEqual([listing]);
    expect(screen.state.cantOpen).toBeNull();
  });

  test("a site that doesn't answer: the Host is told, and trying again opens the Room", async () => {
    siteIs(() => {
      throw new TypeError("Failed to fetch");
    });
    const screen = newScreen();
    await screen.begin();
    expect(screen.state.cantOpen).toMatch(/didn't answer/);
    expect(screen.state.room).toBeNull();
    expect(FakeSocket.all).toHaveLength(0);

    siteIs(workingSite);
    await screen.begin();
    expect(screen.state.cantOpen).toBeNull();
    FakeSocket.latest.open();
    FakeSocket.latest.say(roomOpened);
    expect(screen.state.room?.code).toBe("ABCD");
    expect(screen.state.games).toEqual([listing]);
  });

  test("the Lobby lists the Library's Games: an uploaded one by its published Version's id, with its Creator's name and its description", async () => {
    const uploaded = { id: "g1", playId: "g1-v2", title: "Best Word", players: { min: 3, max: 8 }, look: { font: "rounded" }, description: "Words.", creator: "Ada", madeBy: "AI-made", publishedAt: 100, votes: 0, plays: 0 };
    siteIs((path) => (path === "/api/library" ? answer([inLibrary, uploaded]) : workingSite(path)));
    const screen = newScreen();
    await screen.begin();
    expect(screen.state.games).toEqual([listing, { id: "g1-v2", title: "Best Word", players: { min: 3, max: 8 }, look: { font: "rounded" }, creator: "Ada", uploaded: true, madeBy: "AI-made", description: "Words." }]);
  });

  test("a site that answers with an error, for its config or its Games: the Host is told, and no Room is asked for", async () => {
    for (const broken of ["/api/config", "/api/library"]) {
      siteIs((path) => (path === broken ? answer({ error: "internal" }, 500) : workingSite(path)));
      const screen = newScreen();
      await screen.begin();
      expect(screen.state.cantOpen, broken).toMatch(/answered with an error/);
      expect(FakeSocket.all).toHaveLength(0);
    }
  });

  test("a failed try's notice is gone while the next try is under way", async () => {
    siteIs(() => answer({}, 500));
    const screen = newScreen();
    await screen.begin();
    let finish: (response: Response) => void = () => undefined;
    siteIs(() => new Promise<Response>((resolve) => (finish = resolve)));
    const again = screen.begin();
    expect(screen.state.cantOpen).toBeNull();
    finish(answer({}, 500));
    await again;
    expect(screen.state.cantOpen).not.toBeNull();
  });
});

describe("a Room that can't be reached", () => {
  test("a Room that opens within a few seconds: the Host is never told it is still trying", async () => {
    siteIs(workingSite);
    const screen = newScreen();
    await screen.begin();
    await vi.advanceTimersByTimeAsync(2_000);
    FakeSocket.latest.open();
    FakeSocket.latest.say(roomOpened);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(screen.state.stillTrying).toBe(false);
  });

  test("a socket that won't open: after about 5 seconds the Host is told it is still trying, and the Room opening ends that", async () => {
    siteIs(workingSite);
    const screen = newScreen();
    await screen.begin();
    FakeSocket.latest.close();
    await vi.advanceTimersByTimeAsync(4_000);
    expect(screen.state.stillTrying).toBe(false);
    await vi.advanceTimersByTimeAsync(1_500);
    expect(screen.state.stillTrying).toBe(true);
    expect(screen.state.cantOpen).toBeNull();

    FakeSocket.latest.open();
    FakeSocket.latest.say(roomOpened);
    expect(screen.state.stillTrying).toBe(false);
    expect(screen.state.room?.code).toBe("ABCD");
  });

  test("Try now opens a fresh socket at once, without waiting out the pause between tries", async () => {
    siteIs(workingSite);
    const screen = newScreen();
    await screen.begin();
    for (let i = 0; i < 5; i++) {
      FakeSocket.latest.close();
      await vi.advanceTimersByTimeAsync(10_000);
    }
    FakeSocket.latest.close();
    const tries = FakeSocket.all.length;
    screen.tryNow();
    expect(FakeSocket.all).toHaveLength(tries + 1);
    FakeSocket.latest.open();
    expect(FakeSocket.latest.sent).toEqual([{ type: "openRoom", v: 2 }]);
  });

  test("a socket that opens but hears nothing back is still trying too", async () => {
    siteIs(workingSite);
    const screen = newScreen();
    await screen.begin();
    FakeSocket.latest.open();
    await vi.advanceTimersByTimeAsync(6_000);
    expect(screen.state.stillTrying).toBe(true);
  });

  test("a new Room, after the last one is gone, gets its few seconds again before the Host is told", async () => {
    siteIs(workingSite);
    const screen = newScreen();
    await screen.begin();
    FakeSocket.latest.open();
    FakeSocket.latest.say(roomOpened);
    FakeSocket.latest.say({ type: "closed", reason: "hostClosed" });
    screen.openNewRoom();
    await vi.advanceTimersByTimeAsync(4_000);
    expect(screen.state.stillTrying).toBe(false);
    await vi.advanceTimersByTimeAsync(1_500);
    expect(screen.state.stillTrying).toBe(true);
  });

  test("a closed page doesn't tell anyone it is still trying", async () => {
    siteIs(workingSite);
    const screen = newScreen();
    await screen.begin();
    screen.close();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(screen.state.stillTrying).toBe(false);
  });
});

describe("a Screen page that is closed", () => {
  test("before the site answered: it opens no Room", async () => {
    siteIs(workingSite);
    const screen = newScreen();
    const beginning = screen.begin();
    screen.close();
    await beginning;
    expect(FakeSocket.all).toHaveLength(0);
    expect(screen.state.cantOpen).toBeNull();
  });

  test("with its socket open: the socket is closed and not opened again", async () => {
    siteIs(workingSite);
    const screen = newScreen();
    await screen.begin();
    const socket = FakeSocket.latest;
    socket.open();
    screen.close();
    expect(socket.readyState).toBe(3);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(FakeSocket.all).toHaveLength(1);
  });
});

describe("the chosen Game", () => {
  /** A Screen in its Lobby, its Room open; `socket.sent` starts empty. */
  async function inLobby(play?: string): Promise<{ screen: ScreenRoom; socket: FakeSocket }> {
    const screen = new ScreenRoom({ append() {} } as unknown as HTMLElement, play === undefined ? {} : { play });
    await screen.begin();
    const socket = FakeSocket.latest;
    socket.open();
    socket.sent.length = 0;
    socket.say({ type: "roomOpened", hostToken: "host-token-0123456789", room: emptyRoom });
    return { screen, socket };
  }

  test("a Screen that has chosen nothing says so when its Room opens", async () => {
    const { screen, socket } = await inLobby();
    expect(screen.state.chosenId).toBeNull();
    expect(socket.sent).toEqual([{ type: "chooseGame", title: null }]);
  });

  test("picking a Game makes it the chosen one and tells the server its title", async () => {
    const { screen, socket } = await inLobby();
    socket.sent.length = 0;
    screen.choose("counts");
    expect(screen.state.chosenId).toBe("counts");
    expect(socket.sent).toEqual([{ type: "chooseGame", title: "Counts" }]);
  });

  test("a Game that isn't offered can't be chosen", async () => {
    const { screen, socket } = await inLobby();
    socket.sent.length = 0;
    screen.choose("no-such-game");
    expect(screen.state.chosenId).toBeNull();
    expect(socket.sent).toEqual([]);
  });

  test("after the socket drops and comes back, the server is told the chosen Game again", async () => {
    const { screen, socket } = await inLobby();
    screen.choose("counts");
    socket.close();
    vi.advanceTimersByTime(1_000);
    const fresh = FakeSocket.latest;
    expect(fresh).not.toBe(socket);
    fresh.open();
    fresh.say({ type: "roomOpened", hostToken: "host-token-0123456789", room: emptyRoom });
    expect(fresh.sent.at(-1)).toEqual({ type: "chooseGame", title: "Counts" });
  });

  test("a reloaded Screen has the Game its Room had chosen, as the server kept it, and doesn't tell the phones there is none", async () => {
    // A new page: it has chosen nothing itself. The server's Room still says Counts.
    const screen = new ScreenRoom({ append() {} } as unknown as HTMLElement);
    await screen.begin();
    const socket = FakeSocket.latest;
    socket.open();
    socket.sent.length = 0;
    socket.say({ type: "roomOpened", hostToken: "host-token-0123456789", room: { ...emptyRoom, chosen: "Counts" } });
    expect(screen.state.chosenId).toBe("counts");
    expect(socket.sent).not.toContainEqual({ type: "chooseGame", title: null });
  });

  test("a reloaded Screen whose Room had chosen a Game the Lobby no longer offers has none chosen, and says so", async () => {
    const screen = new ScreenRoom({ append() {} } as unknown as HTMLElement);
    await screen.begin();
    const socket = FakeSocket.latest;
    socket.open();
    socket.sent.length = 0;
    socket.say({ type: "roomOpened", hostToken: "host-token-0123456789", room: { ...emptyRoom, chosen: "Unpublished since" } });
    expect(screen.state.chosenId).toBeNull();
    expect(socket.sent).toEqual([{ type: "chooseGame", title: null }]);
  });

  test("a Game the page was opened for (Host this Game, Play it) is chosen from the start", async () => {
    siteIs((path) => (path === "/api/games/the-version" ? answer({ id: "the-version", title: "Tried", players: { min: 2, max: 4 } }) : workingSite(path)));
    const { screen, socket } = await inLobby("the-version");
    expect(screen.state.chosenId).toBe("the-version");
    expect(socket.sent).toEqual([{ type: "chooseGame", title: "Tried" }]);
  });
});
