/**
 * "How many Rooms are open?", answered only to a program on the server itself.
 *
 * The release installer asks it (deploy/check-release.sh): installing a release restarts the
 * server, which closes every open Room, so a new release waits until the answer is 0.
 *
 * It is not a page of the site. A visitor who asks gets the same 404 as for any unknown path, so
 * nobody outside can watch how busy the site is.
 */
import type { IncomingMessage, ServerResponse } from "node:http";

/** Where the installer asks. Caddy refuses the whole /internal/ folder as well (deploy/Caddyfile). */
export const OPEN_ROOMS_PATH = "/internal/open-rooms";

/** The addresses a connection made on this machine comes from: IPv4, IPv6, and IPv4 written as IPv6. */
const THIS_MACHINE = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

/**
 * Whether a request was made by a program on this machine, not passed on from a visitor.
 *
 * Two things must both hold. Its connection comes from this machine: that part can't be faked, it
 * is the address the operating system saw. And it carries no proxy's header: Caddy runs on this
 * machine too, so every visitor's request also arrives from 127.0.0.1, but Caddy writes
 * X-Forwarded-For on each one it passes on, and a visitor can change that header but not remove it.
 */
export function fromThisMachine(request: IncomingMessage): boolean {
  if (request.headers["x-forwarded-for"] !== undefined || request.headers["forwarded"] !== undefined) return false;
  return THIS_MACHINE.has(request.socket.remoteAddress ?? "");
}

/**
 * Answers the request if it is the installer's question, as `{"open": <number>}`. False if it isn't:
 * another path, another method, or not from this machine. Then nothing was written, and the request
 * goes on to the site like any other.
 */
export function answerOpenRooms(request: IncomingMessage, response: ServerResponse, openRooms: () => number): boolean {
  if (request.method !== "GET" || request.url !== OPEN_ROOMS_PATH || !fromThisMachine(request)) return false;
  response.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  response.end(JSON.stringify({ open: openRooms() }));
  return true;
}
