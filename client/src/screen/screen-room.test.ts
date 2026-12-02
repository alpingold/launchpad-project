// Opening a Room, from the Screen's side: the site is a fake fetch, the server a fake WebSocket.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ScreenRoom } from "./screen-room.js";

/** The sockets the page opened, oldest first. */
let sockets: FakeSocket[] = [];

class FakeSocket {
  static readonly OPEN = 1;
  readyState = 0;
  readonly sent: unknown[] = [];
  readonly #listeners = new Map<string, ((event: unknown) => void)[]>();

  constructor() {
    sockets.push(this);
  }

  addEventListener(type: string, listener: (event: unknown) => void): void {
    this.#listeners.set(type, [...(this.#listeners.get(type) ?? []), listener]);
  }

  send(text: string): void {
    this.sent.push(JSON.parse(text));
  }

  close(): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.#tell("close", {});
  }

  /** The server accepts the socket. */
  accept(): void {
    this.readyState = FakeSocket.OPEN;
    this.#tell("open", {});
  }

  /** The server sends a message. */
  say(message: unknown): void {
    this.#tell("message", { data: JSON.stringify(message) });
  }

  #tell(type: string, event: unknown): void {
    for (const listener of this.#listeners.get(type) ?? []) listener(event);
  }
}

const GAMES = [{ id: "sum-it-up", title: "Sum It Up", players: { min: 2, max: 8 } }];
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** A site that answers as it should. */
function workingSite(path: string): Response {
  if (path === "/api/config") return answer({ frameUrl: "https://frame.example/frame.html" });
  if (path === "/api/games") return answer(GAMES);
  return answer({ error: "notFound" }, 404);
}

function siteIs(site: (path: string) => Response | Promise<Response>): void {
  vi.stubGlobal("fetch", async (path: string) => site(path));
}

const newScreen = () => new ScreenRoom({} as HTMLElement);

const roomOpened = {
  type: "roomOpened",
  hostToken: "t".repeat(32),
  room: { code: "ABCD", seats: [], screenConnected: true, match: null, lastMatch: null },
};

beforeEach(() => {
  sockets = [];
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("location", { href: "http://localhost/screen", protocol: "http:" });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("opening a Room", () => {
  test("a site that answers: the Room opens, with the Games to choose from and nothing to report", async () => {
    siteIs(workingSite);
    const screen = newScreen();
    await screen.begin();
    expect(sockets).toHaveLength(1);
    sockets[0]!.accept();
    expect(sockets[0]!.sent).toEqual([{ type: "openRoom", v: 1 }]);
    sockets[0]!.say(roomOpened);
    expect(screen.state.phase).toBe("lobby");
    expect(screen.state.room?.code).toBe("ABCD");
    expect(screen.state.games).toEqual(GAMES);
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
    expect(sockets).toHaveLength(0);

    siteIs(workingSite);
    await screen.begin();
    expect(screen.state.cantOpen).toBeNull();
    sockets[0]!.accept();
    sockets[0]!.say(roomOpened);
    expect(screen.state.room?.code).toBe("ABCD");
    expect(screen.state.games).toEqual(GAMES);
  });

  test("a site that answers with an error, for its config or its Games: the Host is told, and no Room is asked for", async () => {
    for (const broken of ["/api/config", "/api/games"]) {
      siteIs((path) => (path === broken ? answer({ error: "internal" }, 500) : workingSite(path)));
      const screen = newScreen();
      await screen.begin();
      expect(screen.state.cantOpen, broken).toMatch(/answered with an error/);
      expect(sockets).toHaveLength(0);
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

describe("a Screen page that is closed", () => {
  test("before the site answered: it opens no Room", async () => {
    siteIs(workingSite);
    const screen = newScreen();
    const beginning = screen.begin();
    screen.close();
    await beginning;
    expect(sockets).toHaveLength(0);
    expect(screen.state.cantOpen).toBeNull();
  });

  test("with its socket open: the socket is closed and not opened again", async () => {
    vi.useFakeTimers();
    try {
      siteIs(workingSite);
      const screen = newScreen();
      await screen.begin();
      sockets[0]!.accept();
      screen.close();
      expect(sockets[0]!.readyState).toBe(3);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(sockets).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
