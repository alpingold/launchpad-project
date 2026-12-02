// What a network address counts as to the per-address limits.
import { describe, expect, test } from "vitest";
import { addressBlock, WindowLimit } from "./limits.js";

test("an IPv6 address is counted as its /64 block, however it is written", () => {
  const block = "2001:db8:1:2::/64";
  for (const address of ["2001:db8:1:2::1", "2001:0DB8:0001:0002:aaaa:bbbb:cccc:dddd", "2001:db8:1:2:0:0:0:0", "2001:db8:1:2::", "2001:db8:1:2:ffff:ffff:ffff:ffff"]) {
    expect(addressBlock(address), address).toBe(block);
  }
  expect(addressBlock("2001:db8:1:3::1")).toBe("2001:db8:1:3::/64");
  // "::" inside the first four groups, and a network card's name after %.
  expect(addressBlock("2001:db8::7")).toBe("2001:db8:0:0::/64");
  expect(addressBlock("fe80::1%eth0")).toBe("fe80:0:0:0::/64");
  expect(addressBlock("::1")).toBe("0:0:0:0::/64");
});

test("an IPv4 address is counted exactly as it came, also when written inside an IPv6 address", () => {
  for (const address of ["203.0.113.9", "10.0.0.1", "::ffff:203.0.113.9", "::ffff:cb00:7109"]) expect(addressBlock(address)).toBe(address);
});

test("anything that isn't an address is left alone, and a block stays the block it is", () => {
  for (const text of ["unknown", "", "visitor-1", "2001:db8:1:2::/64", "1:2:3"]) expect(addressBlock(text)).toBe(text);
});

describe("a limit per key in a sliding window", () => {
  const clock = { time: 1_000_000, now: () => clock.time, setTimeout: () => () => undefined };

  test("at most `max` in any window; the wait is until the oldest of them leaves it", () => {
    const limit = new WindowLimit(2, 60_000, clock);
    expect(limit.wait("ada")).toBe(0);
    limit.record("ada");
    clock.time += 10_000;
    limit.record("ada");
    expect(limit.wait("ada")).toBe(50_000);
    expect(limit.wait("bo")).toBe(0);
    clock.time += 50_000;
    expect(limit.wait("ada")).toBe(0);
  });

  test("forgetting old keys as new ones are recorded frees only what has left the window", () => {
    const limit = new WindowLimit(1, 60_000, clock);
    for (let n = 0; n < 100; n += 1) limit.record(`visitor-${n}`);
    expect(limit.wait("visitor-0")).toBe(60_000);
    clock.time += 30_000;
    limit.record("bo");
    // A full window after the first hundred: recording now goes through every key.
    clock.time += 30_000;
    limit.record("ada");
    for (let n = 0; n < 100; n += 1) expect(limit.wait(`visitor-${n}`)).toBe(0);
    // Bo is still inside the window, so still refused, for the half of it that is left.
    expect(limit.wait("bo")).toBe(30_000);
    expect(limit.wait("ada")).toBe(60_000);
  });
});
