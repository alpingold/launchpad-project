// The Track's marks: the stages a Generation goes through, and which are done, under way, failed or still to come.
import { expect, test } from "vitest";
import type { Generation, Step } from "./maker-api.js";
import { stepLines, trackMarks } from "./track.js";

const step = (kind: Step["kind"], number: number): Step => ({ number, kind, beganAt: 0, endedAt: 1, outcome: null, problems: null });

const made = (change: Partial<Generation>): Generation => ({
  id: "g1",
  kind: "generation",
  state: "concept",
  idea: "An idea",
  concept: null,
  reason: null,
  waiting: null,
  place: null,
  builds: 0,
  asks: 0,
  asksLeft: 9,
  canRedraft: true,
  gameId: null,
  createdAt: 0,
  updatedAt: 0,
  ...change,
});

/** Each mark as "Name: how it stands (what it says)". */
const said = (generation: Generation) => trackMarks(generation).map((mark) => `${mark.name}: ${mark.mark}${mark.says === "" ? "" : ` (${mark.says})`}`);

test("a Generation has four marks, and the one it is at is the one under way", () => {
  expect(said(made({ state: "concept" }))).toEqual(["Concept: now (being drafted)", "Build: todo", "Playtest: todo", "Ready: todo"]);
  expect(said(made({ state: "review" }))).toEqual(["Concept: now (ready to review)", "Build: todo", "Playtest: todo", "Ready: todo"]);
  expect(said(made({ state: "build", builds: 2 }))).toEqual(["Concept: done (approved)", "Build: now (Build 2)", "Playtest: todo", "Ready: todo"]);
  expect(said(made({ state: "playtest", builds: 2 }))).toEqual(["Concept: done (approved)", "Build: done (2 Builds)", "Playtest: now (being checked)", "Ready: todo"]);
});

test("ready: every mark before it is done, and Ready is where it is", () => {
  expect(said(made({ state: "ready", builds: 1 }))).toEqual(["Concept: done (approved)", "Build: done (1 Build)", "Playtest: done (passed)", "Ready: now (made)"]);
});

test("failed: the mark of the last step it took is the one that failed, and nothing after it was reached", () => {
  const steps = [step("concept", 1), step("build", 2), step("typeFix", 3)];
  expect(said(made({ state: "failed", builds: 1, steps }))).toEqual(["Concept: done (approved)", "Build: failed (failed here)", "Playtest: todo (not reached)", "Ready: todo (not reached)"]);
  expect(said(made({ state: "failed", builds: 4, steps: [...steps, step("playtest", 4)] }))).toEqual([
    "Concept: done (approved)",
    "Build: done (4 Builds)",
    "Playtest: failed (failed here)",
    "Ready: todo (not reached)",
  ]);
  // It failed before it took a step, or the steps didn't come: the first mark.
  expect(said(made({ state: "failed" }))[0]).toBe("Concept: failed (failed here)");
});

test("cancelled: it stopped at the last step's mark, which isn't marked as failed", () => {
  expect(said(made({ state: "cancelled", steps: [step("concept", 1)] }))).toEqual(["Concept: todo (stopped here)", "Build: todo (not reached)", "Playtest: todo (not reached)", "Ready: todo (not reached)"]);
});

test("a Revision has no Concept of its own: its Track starts at Build", () => {
  expect(said(made({ kind: "revision", state: "build", builds: 1 }))).toEqual(["Build: now (Build 1)", "Playtest: todo", "Ready: todo"]);
  expect(said(made({ kind: "revision", state: "ready", builds: 1 }))).toEqual(["Build: done (1 Build)", "Playtest: done (passed)", "Ready: now (made)"]);
});

// "Each step so far": a problem the step before it (of the same stage) also found is shown once, where
// it first came up, with how many tries in a row it came up in.
const found = (kind: Step["kind"], number: number, ...problems: (string | [number, string])[]): Step => ({
  ...step(kind, number),
  outcome: "invalid",
  problems: problems.map((problem) => (typeof problem === "string" ? { stage: "concept", message: problem } : { stage: "play", line: problem[0], message: problem[1] })),
});

/** Each step as "number: problem (tries), ... +how many it repeats". */
const lines = (steps: readonly Step[]) =>
  stepLines(steps).map((line) => `${line.step.number}: ${line.problems.map((problem) => `${problem.text} (${problem.tries})`).join(", ")}${line.repeated === 0 ? "" : ` +${line.repeated}`}`);

test("a problem every Concept draft came up with is shown once, with the number of tries", () => {
  const same = "The answer holds no JSON object.";
  expect(lines([found("concept", 1, same), found("concept", 2, same), found("concept", 3, same)])).toEqual([`1: ${same} (3)`, "2:  +1", "3:  +1"]);
});

test("only what repeats is left out: a new problem in a later try is shown there", () => {
  expect(lines([found("concept", 1, "A", "B"), found("concept", 2, "A", "C"), found("concept", 3, "C")])).toEqual(["1: A (2), B (1)", "2: C (2) +1", "3:  +1"]);
});

test("a Playtest repeats the Playtest before it, though a Build's step comes between them", () => {
  const steps = [step("build", 1), found("playtest", 2, [12, "Never ends."]), step("build", 3), found("playtest", 4, [12, "Never ends."]), step("build", 5), found("playtest", 6, [14, "Never ends."])];
  expect(lines(steps)).toEqual(["1: ", "2: Line 12: Never ends. (2)", "3: ", "4:  +1", "5: ", "6: Line 14: Never ends. (1)"]);
});

test("a problem that skipped a try is shown again: it repeats only the step right before", () => {
  expect(lines([found("concept", 1, "A"), found("concept", 2, "B"), found("concept", 3, "A")])).toEqual(["1: A (1)", "2: B (1)", "3: A (1)"]);
});
