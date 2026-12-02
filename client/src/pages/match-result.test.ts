// How a Match ended, in the words the Screen and each phone show.
import type { MatchResult } from "@boilergames/protocol";
import { expect, test } from "vitest";
import { summarise } from "./match-result.js";

const names = new Map([
  ["s1", "Priya"],
  ["s2", "Marco"],
  ["s3", "Jun"],
]);
const result = (extra: Partial<MatchResult>): MatchResult => ({ title: "Hot Takes", reason: "finished", ...extra });

test("the heading says which Game and how it ended", () => {
  expect(summarise(result({}), names).headline).toBe("Hot Takes finished");
  expect(summarise(result({ reason: "stopped" }), names).headline).toBe("Hot Takes was stopped");
  expect(summarise(result({ reason: "broken" }), names).headline).toBe("Hot Takes broke");
  expect(summarise(result({ reason: "tooFewPlayers" }), names).headline).toBe("Hot Takes ended: too few Players were left");
});

test("with scores and no winners named, the top score wins, and the scores are listed highest first with each Player's place", () => {
  const summary = summarise(result({ scores: { s1: 2150, s2: 2400, s3: 1650 } }), names);
  expect(summary.winners).toEqual([{ id: "s2", name: "Marco" }]);
  expect(summary.wonLine).toBe("Marco wins");
  expect(summary.standings).toEqual([
    { id: "s2", name: "Marco", score: 2400, place: 1 },
    { id: "s1", name: "Priya", score: 2150, place: 2 },
    { id: "s3", name: "Jun", score: 1650, place: 3 },
  ]);
});

test("Players with the same score share a place, and the next place counts them both", () => {
  const summary = summarise(result({ scores: { s1: 5, s2: 5, s3: 1 } }), names);
  expect(summary.standings.map((s) => s.place)).toEqual([1, 1, 3]);
  expect(summary.wonLine).toBe("Priya and Marco win");
});

test("the Game's own winners are the winners, whatever the scores", () => {
  const summary = summarise(result({ scores: { s1: 9, s2: 1 }, winners: ["s2"] }), names);
  expect(summary.winners).toEqual([{ id: "s2", name: "Marco" }]);
});

test("a Match with no winner and no scores has only its heading", () => {
  const summary = summarise(result({}), names);
  expect(summary).toEqual({ headline: "Hot Takes finished", winners: [], wonLine: null, standings: [] });
});

test("a Player who has left since is still listed, without a name", () => {
  expect(summarise(result({ scores: { s9: 3 } }), names).standings).toEqual([{ id: "s9", name: "a Player who left", score: 3, place: 1 }]);
});
