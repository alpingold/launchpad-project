import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Room, ServerToPhone } from "@boilergames/protocol";
import { PhoneSeat } from "./phone-seat.js";

// A phone's driver, with a fake socket and a fake browser: just the parts of one it uses.

/** The socket the phone opened, from the server's end. */
class FakeSocket extends EventTarget {
  static readonly OPEN = 1;
  static last: FakeSocket | undefined;
  readyState = FakeSocket.OPEN;
  readonly sent: unknown[] = [];

  constructor() {
    super();
    FakeSocket.last = this;
  }

  send(text: string): void {
    this.sent.push(JSON.parse(text));
  }

  close(): void {
    this.readyState = 3;
    this.dispatchEvent(new Event("close"));
  }

  open(): void {
    this.dispatchEvent(new Event("open"));
  }

  says(message: ServerToPhone): void {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(message) }));
  }
}

/** A browser's wake lock: it takes the lock back whenever the page is hidden. */
class FakeLock extends EventTarget {
  released = false;

  release(): Promise<void> {
    if (!this.released) {
      this.released = true;
      this.dispatchEvent(new Event("release"));
    }
    return Promise.resolve();
  }
}

class FakePage extends EventTarget {
  visibilityState: "visible" | "hidden" = "visible";
  readonly locks: FakeLock[] = [];

  readonly wakeLock = {
    request: (): Promise<FakeLock> => {
      if (this.visibilityState === "hidden") return Promise.reject(new Error("NotAllowedError"));
      const lock = new FakeLock();
      this.locks.push(lock);
      return Promise.resolve(lock);
    },
  };

  /** The phone sleeps or the page goes to the background: the browser releases every lock. */
  hide(): void {
    this.visibilityState = "hidden";
    for (const lock of this.locks) void lock.release();
    this.dispatchEvent(new Event("visibilitychange"));
  }

  show(): void {
    this.visibilityState = "visible";
    this.dispatchEvent(new Event("visibilitychange"));
  }

  get held(): number {
    return this.locks.filter((lock) => !lock.released).length;
  }
}

const lobby: Room = { code: "ABCD", seats: [{ id: "s1", number: 1, name: "Ada", connected: true }], screenConnected: true, match: null, lastMatch: null, chosen: null };
const inMatch: Room = { ...lobby, match: { gameId: "g", title: "A Game", look: {} } };

/** Lets the promises a wake lock is asked for and released through settle. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

let page: FakePage;

function browser(options: { wakeLock: boolean }): void {
  page = new FakePage();
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("location", { href: "https://example.test/play", protocol: "https:" });
  vi.stubGlobal("document", page);
  vi.stubGlobal("navigator", options.wakeLock ? { wakeLock: page.wakeLock } : {});
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
}

/** A phone seated in a Room that is in its Lobby. */
function seated(): { phone: PhoneSeat; socket: FakeSocket } {
  const phone = new PhoneSeat();
  phone.join("abcd", "Ada");
  const socket = FakeSocket.last!;
  socket.open();
  socket.says({ type: "seated", seatId: "s1", seatToken: "t".repeat(16), room: lobby });
  return { phone, socket };
}

beforeEach(() => browser({ wakeLock: true }));
afterEach(() => vi.unstubAllGlobals());

test("the phone is kept awake during a Match", async () => {
  const { socket } = seated();
  socket.says({ type: "room", room: inMatch });
  await settle();
  expect(page.held).toBe(1);
});

test("a phone that slept during a Match is kept awake again once its page is back", async () => {
  const { socket } = seated();
  socket.says({ type: "room", room: inMatch });
  await settle();

  page.hide();
  await settle();
  expect(page.held).toBe(0);

  page.show();
  await settle();
  expect(page.held).toBe(1);
});

test("the phone is not kept awake once the Match is over", async () => {
  const { socket } = seated();
  socket.says({ type: "room", room: inMatch });
  await settle();
  socket.says({ type: "room", room: lobby });
  await settle();
  expect(page.held).toBe(0);

  // Nor does coming back to the page in the Lobby ask for it.
  page.hide();
  page.show();
  await settle();
  expect(page.held).toBe(0);
});

test("a Match that ends while the phone sleeps leaves it free to sleep when its page is back", async () => {
  const { socket } = seated();
  socket.says({ type: "room", room: inMatch });
  await settle();
  page.hide();
  socket.says({ type: "room", room: lobby });
  page.show();
  await settle();
  expect(page.held).toBe(0);
});

test("the phone is not kept awake after the Room closes during a Match", async () => {
  const { socket } = seated();
  socket.says({ type: "room", room: inMatch });
  await settle();
  socket.says({ type: "closed", reason: "hostClosed" });
  await settle();
  expect(page.held).toBe(0);

  page.hide();
  page.show();
  await settle();
  expect(page.held).toBe(0);
});

test("a browser without wake locks still plays the Match", async () => {
  browser({ wakeLock: false });
  const { phone, socket } = seated();
  socket.says({ type: "room", room: inMatch });
  socket.says({ type: "view", view: { parts: [] }, timerMs: null });
  await settle();
  page.hide();
  page.show();
  await settle();

  expect(phone.state.phase).toBe("seated");
  expect(phone.state.room?.match?.title).toBe("A Game");
  expect(phone.state.view).not.toBeNull();
  phone.act({ part: "x" });
  expect(socket.sent.at(-1)).toEqual({ type: "action", action: { part: "x" } });
});

test("Try now, after the connection is lost, opens a new socket at once and takes the Seat back", () => {
  const { phone, socket } = seated();
  socket.close();
  expect(phone.state.online).toBe(false);
  phone.tryNow();
  const fresh = FakeSocket.last!;
  expect(fresh).not.toBe(socket);
  fresh.open();
  expect(fresh.sent).toEqual([{ type: "rejoin", v: 2, code: "ABCD", seatToken: "t".repeat(16) }]);
  expect(phone.state.online).toBe(true);
  // Still seated, with its Room on the page: trying again didn't put up "Joining…".
  expect(phone.state.phase).toBe("seated");
  expect(phone.state.room?.code).toBe("ABCD");
});

test("Try now does nothing on a page with no Seat", () => {
  const phone = new PhoneSeat();
  FakeSocket.last = undefined;
  phone.tryNow();
  expect(FakeSocket.last).toBeUndefined();
});
