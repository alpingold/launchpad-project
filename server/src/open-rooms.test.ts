// Who may ask how many Rooms are open: only a program on the server itself (the release installer).
import type { IncomingMessage } from "node:http";
import { expect, test } from "vitest";
import { fromThisMachine } from "./open-rooms.js";

/** A request as Node hands it to the server: the address its connection came from, and its headers. */
const request = (socket: string | undefined, headers: Record<string, string> = {}) => ({ headers, socket: { remoteAddress: socket } }) as unknown as IncomingMessage;

test("a connection from this machine with no proxy's header is the server itself, in IPv4 or IPv6", () => {
  for (const address of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) expect(fromThisMachine(request(address)), address).toBe(true);
});

test("a connection from any other machine is not, whatever it says", () => {
  for (const address of ["203.0.113.9", "10.0.0.5", "::ffff:10.0.0.5", "2001:db8::1", "127.0.0.1.example", undefined]) expect(fromThisMachine(request(address)), String(address)).toBe(false);
});

test("a request the proxy passed on is a visitor's, though its connection comes from this machine", () => {
  // Caddy runs on the same machine, so its connections are from 127.0.0.1 too. What marks them is
  // the header it writes on every request, which a visitor can change but never remove.
  expect(fromThisMachine(request("127.0.0.1", { "x-forwarded-for": "203.0.113.9" }))).toBe(false);
  expect(fromThisMachine(request("127.0.0.1", { "x-forwarded-for": "127.0.0.1" }))).toBe(false);
  expect(fromThisMachine(request("127.0.0.1", { "x-forwarded-for": "" }))).toBe(false);
  expect(fromThisMachine(request("::1", { forwarded: "for=203.0.113.9" }))).toBe(false);
});
