// The Screen's side of a Room, from the outside: what it sends the server while a Match runs.
//
// Nothing of the Screen's own is replaced. The test stands in for the browser around it: the site's
// HTTP (`fetch`), the socket to the server (`WebSocket`), and the Game frame's iframe, which here
// runs the real Engine with a small Game, the way the frame's worker does.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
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
  readyState = 0;
  readonly sent: Record<string, unknown>[] = [];
  readonly #listeners = new Map<string, Listener[]>();

  constructor() {
    FakeSocket.latest = this;
  }
  addEventListener(type: string, listener: Listener): void {
    this.#listeners.set(type, [...(this.#listeners.get(type) ?? []), listener]);
  }
  send(text: string): void {
    this.sent.push(JSON.parse(text) as Record<string, unknown>);
  }
  close(): void {
    this.readyState = 3;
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

const listing = { id: "counts", title: "Counts", players: { min: 2, max: 4 } };

beforeEach(() => {
  // Only the clock is held still, so a timer's milliseconds left are exact.
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  pageListeners = [];
  vi.stubGlobal("location", { href: "http://localhost:3000/screen", protocol: "http:" });
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("window", { addEventListener: (_type: string, listener: Listener) => pageListeners.push(listener), removeEventListener() {} });
  vi.stubGlobal("document", { createElement: fakeIframe });
  vi.stubGlobal("fetch", (url: string) => {
    const body = url === "/api/config" ? { frameUrl: "http://localhost:3001/v1/" } : url === "/api/games" ? [listing] : "the Game's code";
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
  const room: Room = { code: "ABCD", seats: [{ id: "a", name: "Ada", connected: true }, { id: "b", name: "Ben", connected: true }], screenConnected: true, match: null, lastMatch: null };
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
