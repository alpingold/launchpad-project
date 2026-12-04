// Mash-Up Monsters, played to its end by the simulator; who draws what; and the biggest drawings.
import type { Drawing } from "@boilergames/sdk/v1";
import { MAX_DRAWING_POINTS, MAX_PATH_LENGTH, MAX_SHAPES, MAX_STROKES } from "@boilergames/sdk/v1/check";
import { MAX_STATE_BYTES, simulate, startMatch, type Match } from "@boilergames/sdk/v1/engine";
import { describe, expect, test } from "vitest";
import mashUp, { artistOf, KEPT_POINTS, monster, PARTS, RATINGS, thin, type State } from "./index.js";

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

describe("the simulator plays it to its end", () => {
  test.each(SEEDS)("with the fewest Players, seed %i", (seed) => {
    expect(simulate(mashUp, { players: 4, seed })).toMatchObject({ ok: true, problems: [] });
  });

  test.each(SEEDS)("with the most Players, seed %i", (seed) => {
    expect(simulate(mashUp, { players: 12, seed })).toMatchObject({ ok: true, problems: [] });
  });

  test.each(SEEDS)("with the most Players, seven of them leaving, seed %i", (seed) => {
    expect(simulate(mashUp, { players: 12, seed, leavers: 7 })).toMatchObject({ ok: true, problems: [] });
  });

  test.each(SEEDS)("with joiners, who wait for the next Match, seed %i", (seed) => {
    expect(simulate(mashUp, { players: 4, seed, joiners: 8 })).toMatchObject({ ok: true, problems: [] });
  });
});

const players = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `p${i + 1}`, name: `Player ${i + 1}` }));
const ids = (count: number) => players(count).map((p) => p.id);

function begin(count: number, seed = 6): Match {
  const begun = startMatch(mashUp, { players: players(count), seed });
  if (!begun.ok) throw new Error(begun.why);
  return begun.match;
}

const state = (match: Match) => match.snapshot().state as State;
const line: Drawing = { strokes: [{ color: "#000000", width: 8, points: [100, 100, 900, 900] }] };

/** Everyone draws every part. */
function drawAll(match: Match, count: number): void {
  for (let part = 0; part < PARTS.length; part++) for (const id of ids(count)) match.act(id, { type: "draw", drawing: line });
}

test("every creature's three parts are drawn by three different Players, and everyone draws one of each part", () => {
  for (const count of [4, 7, 12]) {
    const s = state(begin(count));
    for (let creature = 0; creature < count; creature++) expect(new Set(PARTS.map((_, k) => artistOf(s, creature, k))).size).toBe(PARTS.length);
    for (let k = 0; k < PARTS.length; k++) expect(new Set(Array.from({ length: count }, (_, c) => artistOf(s, c, k))).size).toBe(count);
  }
});

test("a creature's artists can't rate it; everyone else's rating is points for each of its artists", () => {
  const match = begin(5);
  drawAll(match, 5);
  expect(state(match).phase).toBe("show");
  const s = state(match);
  const creature = s.lineup[0]!;
  const drew = PARTS.map((_, k) => artistOf(s, creature, k));
  const others = ids(5).filter((id) => !drew.includes(id));
  expect(match.act(drew[0]!, { type: "rate", points: 2 })).toMatchObject({ status: "ignored" });
  match.act(others[0]!, { type: "rate", points: 2 });
  match.act(others[1]!, { type: "rate", points: 1 });
  expect(state(match).settled).toBe(true);
  match.timerFired();
  for (const id of drew) expect(state(match).scores[id]).toBe(3);
  for (const id of others) expect(state(match).scores[id] ?? 0).toBe(0);
});

test("only the listed ratings are taken", () => {
  const match = begin(4);
  drawAll(match, 4);
  const s = state(match);
  const drew = PARTS.map((_, k) => artistOf(s, s.lineup[0]!, k));
  const rater = ids(4).find((id) => !drew.includes(id))!;
  expect(match.act(rater, { type: "rate", points: 99 })).toMatchObject({ status: "ignored" });
  expect(RATINGS.map((r) => r.points)).toEqual([0, 1, 2]);
});

test("a creature nobody drew any of is skipped, and the Match ends after Best in show", () => {
  const match = begin(4);
  // Nobody draws anything: three timers, and the show has nothing in it.
  for (let part = 0; part < PARTS.length; part++) match.timerFired();
  expect(state(match)).toMatchObject({ phase: "best", lineup: [] });
  expect(match.timerFired()).toMatchObject({ status: "ended", reason: "finished" });
});

test("three of the biggest drawings still make a creature the site can show", () => {
  // As many strokes and points as a drawing may hold, zig-zagging across the whole pad.
  const perStroke = Math.floor(MAX_DRAWING_POINTS / MAX_STROKES);
  const big: Drawing = {
    strokes: Array.from({ length: MAX_STROKES }, (_, s) => ({
      color: "#000000",
      width: 12,
      points: Array.from({ length: perStroke }, (_, i) => [i % 2 === 0 ? 1000 : 0, (s * perStroke + i) % 1001]).flat(),
    })),
  };
  const long: Drawing = { strokes: [{ color: "#000000", width: 4, points: Array.from({ length: MAX_DRAWING_POINTS }, (_, i) => [1000 - (i % 1001), 1000]).flat() }] };
  for (const drawing of [big, long]) {
    const match = begin(4);
    for (let part = 0; part < PARTS.length; part++) for (const id of ids(4)) expect(match.act(id, { type: "draw", drawing })).not.toMatchObject({ status: "broken" });
    expect(state(match).phase).toBe("show");
    const picture = monster(state(match), state(match).lineup[0]!);
    expect(picture.shapes.length).toBeLessThanOrEqual(MAX_SHAPES);
    for (const shape of picture.shapes) if (shape.shape === "path") expect(shape.d.length).toBeLessThanOrEqual(MAX_PATH_LENGTH);
  }
});

test("a stroke becomes paths that trace it there and back, so nothing is filled in", () => {
  const match = begin(4);
  drawAll(match, 4);
  const paths = monster(state(match), state(match).lineup[0]!).shapes.filter((s) => s.shape === "path");
  expect(paths[0]).toMatchObject({ shape: "path", d: "M 100,100 L 900,900 L 100,100", stroke: "#000000", strokeWidth: 8 });
});

test("twelve Players drawing as much as a pad allows keep the Match's state under 60% of what it may hold", () => {
  const perStroke = Math.floor(MAX_DRAWING_POINTS / MAX_STROKES);
  // Every coordinate three or four digits long, as long as JSON writes them.
  const biggest: Drawing = {
    strokes: Array.from({ length: MAX_STROKES }, (_, s) => ({ color: "#123456", width: 12, points: Array.from({ length: perStroke }, (_, i) => [1000 - (i % 7), 999 - ((s * 7 + i) % 800)]).flat() })),
  };
  const match = begin(12);
  for (let part = 0; part < PARTS.length; part++) for (const id of ids(12)) match.act(id, { type: "draw", drawing: biggest });
  expect(match.snapshot().status).toBe("running");
  // Without thinning it was about 85%. What is left is mostly the 200 strokes each of 36 parts may
  // have, which thinning keeps.
  expect(JSON.stringify(match.snapshot().state).length).toBeLessThan(MAX_STATE_BYTES * 0.6);
});

test("a drawing within the limit is kept as it is; a bigger one keeps each stroke's ends and about its share of points", () => {
  expect(thin(line, KEPT_POINTS)).toBe(line);
  const long: Drawing = { strokes: [{ color: "#000000", width: 4, points: Array.from({ length: 1_000 }, (_, i) => [i, 1000 - i]).flat() }, { color: "#ff0000", width: 4, points: [5, 5] }] };
  const thinned = thin(long, 100);
  const kept = thinned.strokes[0]!.points;
  expect(kept.length / 2).toBeLessThanOrEqual(101);
  expect(kept.slice(0, 2)).toEqual([0, 1000]);
  expect(kept.slice(-2)).toEqual([999, 1]);
  expect(thinned.strokes[1]!.points).toEqual([5, 5]);
});

test("every phone counts down while a creature is rated, artists and raters alike", () => {
  const match = begin(5);
  drawAll(match, 5);
  for (const view of Object.values(match.views().controllers)) expect(view.parts.some((part) => part.kind === "timer")).toBe(true);
});
