// Allotments, played to its end by the simulator, and its scoring.
import { simulate, startMatch } from "@boilergames/sdk/v1/engine";
import { describe, expect, test } from "vitest";
import allotments, { biggestPatches, RESULT_MS } from "./index.js";

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

describe("the simulator plays it to its end", () => {
  test.each(SEEDS)("with the fewest Players, seed %i", (seed) => {
    expect(simulate(allotments, { players: 2, seed })).toMatchObject({ ok: true, problems: [] });
  });

  test.each(SEEDS)("with the most Players, seed %i", (seed) => {
    expect(simulate(allotments, { players: 6, seed })).toMatchObject({ ok: true, problems: [] });
  });

  test.each(SEEDS)("with the most Players, three of them leaving, seed %i", (seed) => {
    expect(simulate(allotments, { players: 6, seed, leavers: 3 })).toMatchObject({ ok: true, problems: [] });
  });

  test.each(SEEDS)("with joiners: each one taken in gets a turn, seed %i", (seed) => {
    expect(simulate(allotments, { players: 2, seed, joiners: 4 })).toMatchObject({ ok: true, problems: [] });
    expect(simulate(allotments, { players: 4, seed, leavers: 2, joiners: 3 })).toMatchObject({ ok: true, problems: [] });
  });
});

/** A Match of two where the clock runs out every turn until the board is full. */
function fillBoard() {
  const begun = startMatch(allotments, { players: [{ id: "a", name: "A" }, { id: "b", name: "B" }], seed: 1 });
  if (!begun.ok) throw new Error(begun.why);
  let outcome = begun.outcome;
  for (let turn = 0; turn < 36; turn++) {
    expect(outcome.status).toBe("running");
    outcome = begun.match.timerFired();
  }
  return { match: begun.match, outcome };
}

test("a full board always ends the Match: every turn claims a plot, even one the clock runs out", () => {
  const { match } = fillBoard();
  expect(match.timerFired()).toMatchObject({ status: "ended", reason: "finished" });
});

test("the full board is shown on the Screen with the final patches before the Match ends, and nobody can claim any more", () => {
  const { match, outcome } = fillBoard();
  expect(outcome).toEqual({ status: "running", timer: RESULT_MS });
  const { screen, controllers } = match.views();
  const row = screen.parts.find((part) => part.kind === "row");
  const picture = row?.kind === "row" ? row.parts.find((part) => part.kind === "picture") : undefined;
  if (picture?.kind !== "picture") throw new Error("the Screen shows no board");
  // Every plot is drawn in a gardener's colour: none is left the colour of empty ground.
  expect(picture.shapes).toHaveLength(36);
  expect(picture.shapes.filter((shape) => shape.fill === "surface")).toEqual([]);
  expect(screen.parts[0]).toMatchObject({ kind: "text", text: "The board is full" });
  const scoreboard = screen.parts.find((part) => part.kind === "scoreboard");
  // No phone offers a plot to tap.
  expect(JSON.stringify(controllers)).not.toContain('"action"');

  const ended = match.timerFired();
  expect(ended).toMatchObject({ status: "ended", reason: "finished" });
  // The Match's scores are the ones the Screen was showing.
  expect(ended.status === "ended" && ended.end.scores).toEqual(scoreboard?.kind === "scoreboard" ? scoreboard.scores : undefined);
});

/** Whether a View holds the Kit's timer Part, which counts down the Match's one timer. */
const hasTimer = (view: { readonly parts: readonly { readonly kind: string }[] }) => view.parts.some((part) => part.kind === "timer");

test("every gardener's phone shows the turn's countdown, not only the one whose turn it is, and none once the board is full", () => {
  const begun = startMatch(allotments, { players: [{ id: "a", name: "A" }, { id: "b", name: "B" }, { id: "c", name: "C" }], seed: 1 });
  if (!begun.ok) throw new Error(begun.why);
  for (let turn = 0; turn < 3; turn++) {
    const { screen, controllers } = begun.match.views();
    expect(Object.keys(controllers)).toHaveLength(3);
    expect(hasTimer(screen)).toBe(true);
    expect(Object.values(controllers).every(hasTimer)).toBe(true);
    begun.match.timerFired();
  }

  const { match } = fillBoard();
  const { screen, controllers } = match.views();
  expect(hasTimer(screen)).toBe(false);
  expect(Object.values(controllers).some(hasTimer)).toBe(false);
});

test("a gardener leaving while the full board is shown doesn't keep it up any longer", () => {
  const { match } = fillBoard();
  expect(match.setPlayers([{ id: "a", name: "A" }])).not.toMatchObject({ timer: expect.anything() });
});

test("scores each gardener's biggest patch of plots joined side by side, not corner to corner", () => {
  const a = "a";
  const b = "b";
  const _ = null;
  // prettier-ignore
  const plots = [
    a, a, _, b, _, _,
    _, a, _, _, b, _,
    _, _, _, _, _, _,
    b, b, b, _, a, _,
    _, _, _, _, _, _,
    _, _, _, _, _, _,
  ];
  expect(biggestPatches(plots, [{ id: a, name: "A" }, { id: b, name: "B" }])).toEqual({ a: 3, b: 3 });
});
