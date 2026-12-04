// Full Steam, played to its end by the simulator; its scoring; and the Engineer's secret.
import { simulate, startMatch, type Match } from "@boilergames/sdk/v1/engine";
import { describe, expect, test } from "vitest";
import fullSteam, { BURST_MAX, BURST_MIN, LAST_OUT_BONUS, ROUNDS, type State } from "./index.js";

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

describe("the simulator plays it to its end", () => {
  test.each(SEEDS)("with the fewest Players, seed %i", (seed) => {
    expect(simulate(fullSteam, { players: 3, seed })).toMatchObject({ ok: true, problems: [] });
  });

  test.each(SEEDS)("with the most Players, seed %i", (seed) => {
    expect(simulate(fullSteam, { players: 16, seed })).toMatchObject({ ok: true, problems: [] });
  });

  test.each(SEEDS)("with twelve Players, six of them leaving, seed %i", (seed) => {
    expect(simulate(fullSteam, { players: 12, seed, leavers: 6 })).toMatchObject({ ok: true, problems: [] });
  });

  test.each(SEEDS)("with joiners, who join in, seed %i", (seed) => {
    expect(simulate(fullSteam, { players: 3, seed, joiners: 9 })).toMatchObject({ ok: true, problems: [] });
  });
});

const players = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `p${i + 1}`, name: `Player ${i + 1}` }));

function begin(count: number, seed = 5): Match {
  const begun = startMatch(fullSteam, { players: players(count), seed });
  if (!begun.ok) throw new Error(begun.why);
  return begun.match;
}

const state = (match: Match) => match.snapshot().state as State;

/** Lets the pressure rise once. */
const tick = (match: Match) => match.timerFired();

test("the Engineer's range holds the burst point, only the Engineer's phone shows it, and the Screen never shows the burst point before the result", () => {
  for (const seed of SEEDS) {
    const match = begin(5, seed);
    const { burst, hint, engineer } = state(match);
    expect(burst).toBeGreaterThanOrEqual(BURST_MIN);
    expect(burst).toBeLessThanOrEqual(BURST_MAX);
    expect(hint.low).toBeLessThanOrEqual(burst);
    expect(hint.high).toBeGreaterThanOrEqual(burst);
    const range = `between ${hint.low} and ${hint.high}`;
    for (const [id, view] of Object.entries(match.views().controllers)) expect(JSON.stringify(view).includes(range)).toBe(id === engineer);
    expect(JSON.stringify(match.views().screen)).not.toContain(range);
    // Rising: the Screen shows the pressure, never where it bursts.
    tick(match);
    while (state(match).phase === "rising") {
      expect(JSON.stringify(match.views().screen)).not.toContain(`at ${burst}`);
      tick(match);
    }
  }
});

test("a vent banks the pressure; the highest vent gets the bonus; whoever is still in when it bursts gets nothing", () => {
  const match = begin(3);
  tick(match); // The briefing is over: the pressure starts at 0.
  tick(match); // It rises once.
  const first = state(match).pressure;
  expect(first).toBeGreaterThan(0);
  match.act("p1", { type: "vent" });
  // Ride it until it would burst on the next tick, then vent p2 there.
  while (state(match).pressure + 8 < state(match).burst) tick(match);
  const second = state(match).pressure;
  match.act("p2", { type: "vent" });
  // p3 stays in until the boiler bursts.
  while (state(match).phase === "rising") tick(match);
  const result = state(match);
  expect(result.blew).toBe(true);
  expect(result.earned).toEqual({ p1: first, p2: second + (second > first ? LAST_OUT_BONUS : 0), p3: 0 });
  expect(match.views().screen.parts).toEqual(expect.arrayContaining([{ kind: "text", size: "huge", tone: "bad", text: `BOOM at ${result.burst}` }]));
});

test("once everyone has vented the round ends at once, without a burst, and the Match ends after the last round's result", () => {
  const match = begin(3);
  for (let round = 0; round < ROUNDS; round++) {
    tick(match);
    tick(match);
    for (const id of ["p1", "p2", "p3"]) match.act(id, { type: "vent" });
    expect(state(match)).toMatchObject({ phase: "result", blew: false });
    const shown = tick(match);
    if (round < ROUNDS - 1) expect(shown).toMatchObject({ status: "running" });
    else expect(shown).toMatchObject({ status: "ended", reason: "finished" });
  }
});

test("a vent is only taken while the pressure rises, and only once", () => {
  const match = begin(3);
  expect(match.act("p1", { type: "vent" })).toMatchObject({ status: "ignored" });
  tick(match);
  match.act("p1", { type: "vent" });
  expect(match.act("p1", { type: "vent" })).toMatchObject({ status: "ignored" });
});

test("when the last Player still in leaves, the round ends", () => {
  const match = begin(3);
  tick(match);
  match.act("p1", { type: "vent" });
  match.act("p2", { type: "vent" });
  match.setPlayers(players(2));
  expect(state(match)).toMatchObject({ phase: "result", blew: false });
});

test("a newcomer during the briefing plays that round; one who comes while it rises waits for the next", () => {
  const match = begin(3);
  match.setPlayers(players(4));
  expect(state(match).playing).toContain("p4");
  tick(match);
  match.setPlayers(players(5));
  expect(state(match).playing).not.toContain("p5");
  expect(JSON.stringify(match.views().controllers["p5"])).toContain("next round");
});

test("every round has a different Engineer while there are Players who haven't had a turn", () => {
  const match = begin(8);
  const engineers: (string | null)[] = [];
  for (let round = 0; round < ROUNDS; round++) {
    engineers.push(state(match).engineer);
    tick(match);
    for (let i = 1; i <= 8; i++) match.act(`p${i}`, { type: "vent" });
    tick(match);
  }
  expect(new Set(engineers).size).toBe(ROUNDS);
});
