/**
 * A limit on how often something may happen per key (an email address, a visitor's address, or one
 * key for the whole site) within a sliding window: at most `max` in any `windowMs`.
 *
 * Kept in memory (the Rooms' limits are these too): a restart forgets them. That lets someone who knew when the
 * server restarts send one more burst, which is acceptable for limits whose job is to stop a flood.
 */
import { isIPv6 } from "node:net";
import type { Clock } from "./rooms.js";

/**
 * How many of an IPv6 address's eight groups name the connection it belongs to: the first four,
 * its /64 block. An internet provider hands one home or phone a whole /64 (18 billion billion
 * addresses), and a device may pick a new one whenever it likes. Counted one by one, every
 * per-address limit would be no limit at all for anyone on IPv6.
 */
export const IPV6_BLOCK_GROUPS = 4;

/**
 * What the per-address limits count a network address as. An IPv6 address becomes its /64 block,
 * written one way ("2001:db8:1:2::/64") however the address itself was written. Anything else is
 * returned as it came: an IPv4 address is one visitor (or one shared campus address) already, and
 * so is an IPv4 address written inside an IPv6 one ("::ffff:203.0.113.9"), which is how Node shows
 * an IPv4 visitor on a socket that takes both.
 */
export function addressBlock(address: string): string {
  // "fe80::1%eth0": the part after % names a network card, not the address.
  const bare = address.split("%")[0] ?? address;
  if (!isIPv6(bare) || bare.includes(".")) return address;
  // "::" stands for as many zero groups as it takes to make eight.
  const [head = "", tail] = bare.split("::");
  const front = head === "" ? [] : head.split(":");
  const back = tail === undefined || tail === "" ? [] : tail.split(":");
  const groups = (tail === undefined ? front : [...front, ...Array<string>(8 - front.length - back.length).fill("0"), ...back]).map((group) => parseInt(group, 16));
  // The same IPv4-inside-IPv6 address with its last part in hex ("::ffff:cb00:7109").
  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) return address;
  return `${groups.slice(0, IPV6_BLOCK_GROUPS).map((group) => group.toString(16)).join(":")}::/64`;
}

export class WindowLimit {
  readonly #events = new Map<string, number[]>();
  /** When the keys were last gone through. */
  #sweptAt = -Infinity;

  constructor(
    readonly max: number,
    readonly windowMs: number,
    private readonly clock: Clock,
  ) {}

  /** How long, in milliseconds, until `key` may have another: 0 if it may now. */
  wait(key: string): number {
    const recent = this.#recent(key);
    if (recent.length < this.max) return 0;
    // The oldest of the last `max` must leave the window first.
    return (recent[recent.length - this.max] ?? 0) + this.windowMs - this.clock.now();
  }

  /**
   * Counts one for `key`. Once a window, it also forgets every key with nothing left in its window,
   * so one-time visitors don't pile up. Done here, not on a timer: keys only arrive through here,
   * so a limit nobody records on has nothing new to forget.
   */
  record(key: string): void {
    const now = this.clock.now();
    if (now - this.#sweptAt >= this.windowMs) this.sweep();
    const recent = this.#recent(key);
    recent.push(now);
    this.#events.set(key, recent);
  }

  /** How many keys are held. */
  get size(): number {
    return this.#events.size;
  }

  /** What `record` does once a window. Nothing needs to call it. */
  sweep(): void {
    this.#sweptAt = this.clock.now();
    for (const key of [...this.#events.keys()]) this.#recent(key);
  }

  #recent(key: string): number[] {
    const since = this.clock.now() - this.windowMs;
    const recent = (this.#events.get(key) ?? []).filter((at) => at > since);
    if (recent.length === 0) this.#events.delete(key);
    else this.#events.set(key, recent);
    return recent;
  }
}
