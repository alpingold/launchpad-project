/**
 * The Track's marks: the stages a Generation goes through (Concept, Build, Playtest, Ready), and how
 * each stands. Worked out from what the Generation's page already has: its state, how many Builds it
 * took, and the steps it took. The page draws them as a line of tape (pages.css, .site-track). And
 * its steps for "Each step so far", each problem shown once (stepLines).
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

/** One step of "Each step so far", with the problems to show under it. */
export interface StepLine {
  readonly step: Step;
  /**
   * The problems it found that the step before it (of its stage) hadn't, as shown ("Line 12: …"),
   * each with how many tries in a row it came up in, from this one on.
   */
  readonly problems: readonly { readonly text: string; readonly tries: number }[];
  /** How many of its problems the step before it (of its stage) found too: shown there, not again. */
  readonly repeated: number;
}

/**
 * Each step, with a problem that repeats the step before it shown once, where it first came up, with
 * the number of tries. "Before it" is the last step of the same stage: a Playtest repeats the last
 * Playtest, though a Build's step comes between them. The same words at another line are another
 * problem.
 */
export function stepLines(steps: readonly Step[]): StepLine[] {
  /** For each stage, its last step's problems, by their text, and where each is shown. */
  const last = new Map<Stage, Map<string, { text: string; tries: number }>>();
  return steps.map((step) => {
    const before = last.get(STAGE_OF[step.kind]);
    const now = new Map<string, { text: string; tries: number }>();
    const problems: { text: string; tries: number }[] = [];
    let repeated = 0;
    for (const problem of step.problems ?? []) {
      const text = `${problem.line === undefined ? "" : `Line ${problem.line}: `}${problem.message}`;
      const shown = before?.get(text);
      if (shown !== undefined && !now.has(text)) {
        shown.tries += 1;
        repeated += 1;
        now.set(text, shown);
        continue;
      }
      const line = { text, tries: 1 };
      problems.push(line);
      if (!now.has(text)) now.set(text, line);
    }
    last.set(STAGE_OF[step.kind], now);
    return { step, problems, repeated };
  });
}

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
