// The Screen's and a phone's first message carry the protocol's version as the protocol package
// says it, not a number written again here: with the package saying another, they say that one.
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const VERSION = 7;
vi.mock("@boilergames/protocol", async (original) => ({ ...(await original<typeof import("@boilergames/protocol")>()), PROTOCOL_VERSION: 7 }));

class FakeSocket extends EventTarget {
  static readonly OPEN = 1;
  static latest: FakeSocket;
  readyState = FakeSocket.OPEN;
  readonly sent: unknown[] = [];
  constructor() {
    super();
    FakeSocket.latest = this;
  }
  send(text: string): void {
    this.sent.push(JSON.parse(text));
  }
  close(): void {}
}

beforeEach(() => {
  vi.stubGlobal("location", { href: "http://localhost:3000/", protocol: "http:" });
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("fetch", async (path: string) => new Response(JSON.stringify(path === "/api/config" ? { frameUrl: "http://localhost:3001/v1/" } : [])));
});
afterEach(() => vi.unstubAllGlobals());

test("a Screen opens its Room with the protocol's version", async () => {
  const { ScreenRoom } = await import("../screen/screen-room.js");
  await new ScreenRoom({} as HTMLElement).begin();
  FakeSocket.latest.dispatchEvent(new Event("open"));
  expect(FakeSocket.latest.sent).toEqual([{ type: "openRoom", v: VERSION }]);
});

test("a phone joins with the protocol's version", async () => {
  const { PhoneSeat } = await import("../play/phone-seat.js");
  new PhoneSeat().join("ABCD", "Ada");
  FakeSocket.latest.dispatchEvent(new Event("open"));
  expect(FakeSocket.latest.sent).toEqual([{ type: "join", v: VERSION, code: "ABCD", name: "Ada" }]);
});
