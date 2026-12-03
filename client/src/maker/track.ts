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
  // First the counting: for each step, the problems it shows with their tries so far, and how many it
  // repeats. A later step adds its tries to the step where a problem is shown. Only then the lines,
  // so no line is changed once it is made.
  const counted = steps.map(() => ({ texts: [] as string[], tries: [] as number[], repeated: 0 }));
  /** For each stage, its last step's problems, by their text, and where each is shown: the step and its place there. */
  const last = new Map<Stage, Map<string, { readonly at: number; readonly index: number }>>();
  steps.forEach((step, at) => {
    const mine = counted[at]!;
    const before = last.get(STAGE_OF[step.kind]);
    const now = new Map<string, { readonly at: number; readonly index: number }>();
    for (const problem of step.problems ?? []) {
      const text = `${problem.line === undefined ? "" : `Line ${problem.line}: `}${problem.message}`;
      const shown = before?.get(text);
      if (shown !== undefined && !now.has(text)) {
        counted[shown.at]!.tries[shown.index]! += 1;
        mine.repeated += 1;
        now.set(text, shown);
        continue;
      }
      if (!now.has(text)) now.set(text, { at, index: mine.texts.length });
      mine.texts.push(text);
      mine.tries.push(1);
    }
    last.set(STAGE_OF[step.kind], now);
  });
  return steps.map((step, at) => {
    const { texts, tries, repeated } = counted[at]!;
    return { step, problems: texts.map((text, index) => ({ text, tries: tries[index]! })), repeated };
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
