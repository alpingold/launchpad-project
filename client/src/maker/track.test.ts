// The Track's marks: the stages a Generation goes through, and which are done, under way, failed or still to come.
import { expect, test } from "vitest";
import type { Generation, Step } from "./maker-api.js";
import { trackMarks } from "./track.js";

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
