// Read the Room, played to its end by the simulator; its averages and scoring.
import { availableActions } from "@boilergames/sdk/v1/check";
import { simulate, startMatch, type Match } from "@boilergames/sdk/v1/engine";
import { describe, expect, test } from "vitest";
import readTheRoom, { MAJORITY_POINTS, mostCommon, QUESTIONS, ROUNDS, type State } from "./index.js";

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

describe("the simulator plays it to its end", () => {
  test.each(SEEDS)("with the fewest Players, seed %i", (seed) => {
    expect(simulate(readTheRoom, { players: 3, seed })).toMatchObject({ ok: true, problems: [] });
  });

  test.each(SEEDS)("with the most Players, seed %i", (seed) => {
    expect(simulate(readTheRoom, { players: 16, seed })).toMatchObject({ ok: true, problems: [] });
  });

  test.each(SEEDS)("with twelve Players, eight of them leaving, seed %i", (seed) => {
    expect(simulate(readTheRoom, { players: 12, seed, leavers: 8 })).toMatchObject({ ok: true, problems: [] });
  });

  test.each(SEEDS)("with joiners, who join in at once, seed %i", (seed) => {
    expect(simulate(readTheRoom, { players: 3, seed, joiners: 9 })).toMatchObject({ ok: true, problems: [] });
  });
});

const players = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `p${i + 1}`, name: `Player ${i + 1}` }));

function begin(count: number, seed = 2): Match {
  const begun = startMatch(readTheRoom, { players: players(count), seed });
  if (!begun.ok) throw new Error(begun.why);
  return begun.match;
}

const state = (match: Match) => match.snapshot().state as State;

test("each Match asks different questions", () => {
  const match = begin(3);
  expect(new Set(state(match).deck).size).toBe(ROUNDS);
  expect(QUESTIONS.length).toBeGreaterThanOrEqual(ROUNDS);
});

test("a Player answers, then guesses; the round ends once everyone has done both", () => {
  const match = begin(3);
  expect(match.act("p1", { type: "guess", value: 5 })).toMatchObject({ status: "ignored" });
  match.act("p1", { type: "answer", value: 2 });
  expect(match.act("p1", { type: "answer", value: 3 })).toMatchObject({ status: "ignored" });
  match.act("p1", { type: "guess", value: 4 });
  match.act("p2", { type: "answer", value: 4 });
  match.act("p2", { type: "guess", value: 9 });
  match.act("p3", { type: "answer", value: 4 });
  match.act("p3", { type: "guess", value: 6 });
  // Average of 2, 4 and 4: 3.3. p1 is 0.7 off (2), p3 2.7 off (0), p2 5.7 off (0); 4 is the most common answer.
  expect(state(match)).toMatchObject({ phase: "reveal", average: 3.3, earned: { p1: 2, p2: MAJORITY_POINTS, p3: MAJORITY_POINTS } });
  expect(match.views().screen.parts).toEqual(expect.arrayContaining([{ kind: "text", size: "big", tone: "good", text: "Best read: Player 1" }]));
});

test("a phone's scale is a number line in two rows: each of 0 to 10 tapped on its own cell, with its number on it", () => {
  const match = begin(3);
  for (const type of ["answer", "guess"]) {
    expect(availableActions(match.views().controllers["p1"]!)).toEqual(Array.from({ length: 11 }, (_, value) => ({ kind: "exact", action: { type, value } })));
    const picture = match.views().controllers["p1"]!.parts.find((part) => part.kind === "picture");
    if (picture?.kind !== "picture") throw new Error("no picture");
    const columns = picture.shapes.filter((shape) => shape.action !== undefined);
    const labels = picture.shapes.filter((shape) => shape.shape === "label");
    columns.forEach((column, value) => {
      // Unfilled, so nothing hides the dot, and the label drawn on it is its number.
      expect(column).toMatchObject({ shape: "rect", fill: "none" });
      if (column.shape !== "rect") return;
      // 0 to 5 on top, 6 to 10 below.
      expect(column.y).toBe(value <= 5 ? 0 : column.height);
      const label = labels[value]!;
      expect(label).toMatchObject({ text: String(value) });
      if (label.shape === "label") {
        expect(label.x > column.x && label.x < column.x + column.width).toBe(true);
        expect(label.y > column.y && label.y < column.y + column.height).toBe(true);
      }
    });
    match.act("p1", { type, value: 5 });
  }
});

test("only whole numbers from 0 to 10 are taken", () => {
  const match = begin(3);
  expect(match.act("p1", { type: "answer", value: 11 })).toMatchObject({ status: "ignored" });
  expect(match.act("p1", { type: "answer", value: 2.5 })).toMatchObject({ status: "ignored" });
});

test("the most common answer counts every tie", () => {
  expect(mostCommon([1, 1, 5, 5, 9]).sort()).toEqual([1, 5]);
  expect(mostCommon([])).toEqual([]);
});

test("someone who leaves drops out of the average and isn't waited for", () => {
  const match = begin(4);
  match.act("p1", { type: "answer", value: 10 });
  for (const id of ["p2", "p3"]) {
    match.act(id, { type: "answer", value: 0 });
    match.act(id, { type: "guess", value: 0 });
  }
  match.act("p4", { type: "answer", value: 0 });
  match.act("p4", { type: "guess", value: 0 });
  match.setPlayers(players(4).filter((p) => p.id !== "p1"));
  expect(state(match)).toMatchObject({ phase: "reveal", average: 0 });
});

test("the Match ends after the last round's reveal, and nobody answering is no problem", () => {
  const match = begin(3);
  for (let round = 0; round < ROUNDS; round++) {
    match.timerFired();
    expect(state(match)).toMatchObject({ phase: "reveal", average: null });
    const shown = match.timerFired();
    if (round < ROUNDS - 1) expect(shown).toMatchObject({ status: "running" });
    else expect(shown).toMatchObject({ status: "ended", reason: "finished" });
  }
});
