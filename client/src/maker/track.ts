/**
 * The Track's marks: the stages a Generation goes through (Concept, Build, Playtest, Ready), and how
 * each stands. Worked out from what the Generation's page already has: its state, how many Builds it
 * took, and the steps it took. The page draws them as a line of tape (pages.css, .site-track).
 */
import type { Generation, Step } from "./maker-api.js";

type Stage = "concept" | "build" | "playtest" | "ready";

export interface TrackMark {
  readonly stage: Stage;
  readonly name: string;
  /** Done; where it is now; where it failed; or not reached (yet, or ever). */
  readonly mark: "done" | "now" | "failed" | "todo";
  /** A few words under the name; empty for a stage still to come. */
  readonly says: string;
}

const NAMES: Readonly<Record<Stage, string>> = { concept: "Concept", build: "Build", playtest: "Playtest", ready: "Ready" };

/** The stage each kind of step belongs to. */
const STAGE_OF: Readonly<Record<Step["kind"], Stage>> = { concept: "concept", build: "build", typeFix: "build", playtest: "playtest" };

const builds = (count: number) => `${count} ${count === 1 ? "Build" : "Builds"}`;

export function trackMarks(generation: Generation): TrackMark[] {
  // A Revision changes a Version that exists: no Concept is drafted for it.
  const stages: readonly Stage[] = generation.kind === "revision" ? ["build", "playtest", "ready"] : ["concept", "build", "playtest", "ready"];
  const over = generation.state === "failed" || generation.state === "cancelled";
  const lastStep = generation.steps?.at(-1);
  const stage: Stage = over ? (lastStep === undefined ? stages[0]! : STAGE_OF[lastStep.kind]) : generation.state === "review" ? "concept" : (generation.state as Stage);
  const at = Math.max(0, stages.indexOf(stage));

  return stages.map((name, index): TrackMark => {
    const mark = (how: TrackMark["mark"], says: string): TrackMark => ({ stage: name, name: NAMES[name], mark: how, says });
    if (index < at) return mark("done", name === "concept" ? "approved" : name === "build" ? builds(generation.builds) : "passed");
    if (index > at) return mark("todo", over ? "not reached" : "");
    if (generation.state === "failed") return mark("failed", "failed here");
    if (generation.state === "cancelled") return mark("todo", "stopped here");
    switch (generation.state) {
      case "concept":
        return mark("now", "being drafted");
      case "review":
        return mark("now", "ready to review");
      case "build":
        return mark("now", `Build ${generation.builds}`);
      case "playtest":
        return mark("now", "being checked");
      case "ready":
        return mark("now", "made");
    }
  });
}
