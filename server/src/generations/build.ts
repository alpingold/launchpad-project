/**
 * The Build (BUILD-PLAN Step 31): the AI writes a Game's code, and the Playtest checks it; a failed
 * check goes back to the AI with every problem, a few times at most.
 *
 * - **The skeleton** is made from the Concept, never written by the model: the import, the `Phase`
 *   type (the Concept's phase ids), a state with `phase`, `about` filled in, and each function
 *   declared and left empty. It type-checks as it stands except for what is left to fill in.
 * - **The prompt:** the SDK's reference text (the rules and the types), how the Playtest will test
 *   the file, the Concept and the skeleton. It asks for the whole file in one code block. No example
 *   Game: an example is what every Game then copies (the owner's rule).
 * - **A failed check goes back** as the Concept, the model's last file and every problem with its
 *   line and that line's text (the file is sent without line numbers). Only the latest attempt is sent, so the conversation stays within what the model remembers.
 * - **Two kinds of failure.** Problems from the source, type or bundle stages are a *type fix*:
 *   cheap, and they don't use up a Build. Problems from playing are a *Build*. Both have a cap, and so
 *   has the whole Generation's count of asks (numbers.ts).
 *
 * Only the Playtest runs the code the model writes, in its walled runner: this file only passes text.
 */
import type { Expect, PlaytestRunner, RunResult } from "@boilergames/playtest/client";
import { EVERY_PHASE_RULE, type Concept } from "./concept.js";
import type { ChatMessage, Completion, ModelFailure } from "./model.js";
import { longestCodeBlock } from "./model.js";
import { MAX_BUILDS, MAX_TYPE_FIXES_PER_BUILD } from "./numbers.js";
import { playtestText, rulesText, typesText } from "./reference.js";

/** What a generated Game's Playtest also checks (playtest/src/expect.ts): the Concept's phases, whether it has scoring, its Player count. */
export function expectOf(concept: Concept): Expect {
  return { phases: concept.phases.map((phase) => phase.id), scoring: concept.scoring.kind !== "none", players: concept.players };
}

// --- The skeleton --------------------------------------------------------------------------------

/** A comment's text, safe inside `/* ... *\/` (a Concept's words can't end the comment early). */
const commentSafe = (text: string) => text.replace(/\*\//g, "* /").replace(/\s+/g, " ").trim();

/**
 * The file the model starts from, made from the Concept. Its only type errors are the empty
 * functions, which must return a Step or a View: that is what is left to fill in.
 */
export function skeleton(concept: Concept): string {
  const phases = concept.phases.map((phase) => JSON.stringify(phase.id)).join(" | ");
  const phaseNotes = concept.phases.map((phase) => ` *   - ${phase.id}: ${commentSafe(phase.name)}`).join("\n");
  const about = JSON.stringify({ title: concept.title, players: concept.players, look: concept.look }, null, 2).replace(/\n/g, "\n  ");
  return `import { defineGame, type Context, type ControllerView, type Player, type ScreenView, type Step } from "@boilergames/sdk/v1";

/**
 * The Concept's phases, in the order a Match goes through them. state.phase is always one of them:
 * the Playtest checks that every one is reached.
${phaseNotes}
 */
type Phase = ${phases};

/** Everything the Game keeps between events, as plain data. Add what it needs; keep phase. */
interface State {
  readonly phase: Phase;
}

/** Everything a Player can do, as a union of objects told apart by type. Replace this one. */
type Action = { readonly type: "replaceMe" };

export default defineGame<State, Action>({
  about: ${about},

  start(ctx: Context): Step<State> {},

  onAction(state: State, player: Player, action: Action, ctx: Context): Step<State> {},

  onLeave(state: State, player: Player, ctx: Context): Step<State> {},

  screen(state: State, players: readonly Player[]): ScreenView {},

  controller(state: State, player: Player, players: readonly Player[]): ControllerView<Action> {},

  // Add onTimer(state, ctx) if the Game uses the timer, and onJoin(state, player, ctx) to take Players
  // who arrive during a Match.
});
`;
}

// --- The prompts ---------------------------------------------------------------------------------

function systemText(withConcept = true): string {
  return [
    "You write party games for BoilerGames, a site where a group plays together in one room: one shared screen (the Screen) shows the Game to everyone, and each Player uses their own phone (the Controller). A Game is one TypeScript file, written against the site's SDK.",
    "",
    "The rules the file must follow (the site checks every one):",
    rulesText(),
    "",
    "What the site's Playtest does with the file:",
    playtestText(),
    ...(withConcept
      ? [
          "For this Game it also checks that every one of the Concept's phases is reached (state.phase), that state.phase is never anything else, that scores move when the Concept has scoring, and that about.players is the Concept's.",
          "",
          // The same words as the Concept's prompt (concept.ts): the rule a first file most often breaks.
          EVERY_PHASE_RULE,
        ]
      : []),
    "",
    'The SDK\'s types, everything "@boilergames/sdk/v1" offers. Use only these:',
    "",
    "```ts",
    typesText(),
    "```",
    "",
    "Answer with the whole file, in one TypeScript code block.",
  ].join("\n");
}

function conceptText(concept: Concept): string {
  return `The approved Concept:\n${JSON.stringify(concept, null, 2)}`;
}

/** The first Build's messages: the Concept and the skeleton. */
export function buildMessages(concept: Concept): ChatMessage[] {
  return [
    { role: "system", content: systemText() },
    { role: "user", content: `${conceptText(concept)}\n\nWrite the Game. Start from this file, keep its Phase type, its state's phase and its about, and fill in every function:\n\n\`\`\`ts\n${skeleton(concept)}\`\`\`` },
  ];
}

/** A file in a TypeScript code block, ending with exactly the newlines it has (at least one). */
function fenced(code: string): string {
  return `\`\`\`ts\n${code}${code.endsWith("\n") ? "" : "\n"}\`\`\``;
}

/** The longest a quoted line is, in characters: enough to find it in the file. */
const MAX_QUOTED_LINE = 120;

/**
 * One problem, as the model is told it: its stage and line, the text of that line, then what is
 * wrong. The model is shown the file without line numbers, and counts lines badly: the line's own
 * text is what lets it find the place. `lines` is the file the problem is about, line by line.
 */
function problemLine(problem: { readonly stage: string; readonly message: string; readonly line?: number }, lines: readonly string[]): string {
  if (problem.line === undefined) return `- ${problem.stage}: ${problem.message}`;
  const text = (lines[problem.line - 1] ?? "").trim();
  const quoted = text === "" ? "" : ` (\`${text.length > MAX_QUOTED_LINE ? `${text.slice(0, MAX_QUOTED_LINE)}...` : text}\`)`;
  return `- ${problem.stage}, line ${problem.line}${quoted}: ${problem.message}`;
}

/** A failed check: the Concept (or the Revision's own context), the last file, and every problem. Only the latest attempt. */
export function fixMessages(context: string, lastFile: string, problems: readonly { readonly stage: string; readonly message: string; readonly line?: number }[], withConcept = true): ChatMessage[] {
  const lines = lastFile.split(/\r?\n/);
  return [
    { role: "system", content: systemText(withConcept) },
    {
      role: "user",
      content: `${context}\n\nThis is the file as it stands:\n\n${fenced(lastFile)}\n\nThe site's check found these problems. Fix every one, and answer with the whole corrected file in one TypeScript code block:\n${problems.map((problem) => problemLine(problem, lines)).join("\n")}`,
    },
  ];
}

// --- The loop ------------------------------------------------------------------------------------

type CheckProblem = { readonly stage: string; readonly message: string; readonly line?: number };

/** One thing the Build did, as it ends. */
export interface BuildStep {
  /** A Build (the first file, or one after a play failure) or a type fix. */
  readonly kind: "build" | "typeFix";
  /** Which Build it belongs to, from 1. */
  readonly build: number;
  /** How it came out. */
  readonly outcome: "passed" | "problems" | "noCode" | "modelFailed" | "checkFailed";
  readonly problems: readonly CheckProblem[];
}

/**
 * Where a Build stands: what the pipeline writes down (generations: builds, type_fixes, code) so a
 * restart carries on from the start of the stage it was in.
 */
export interface BuildProgress {
  /** Which Build this is, from 1. */
  readonly builds: number;
  /** Type fixes used in this Build. */
  readonly typeFixes: number;
  /** The last file the model wrote, if any. */
  readonly lastFile?: string;
  /** What the last check found, to go back with the last file. */
  readonly problems?: readonly CheckProblem[];
  /** A file written and not yet checked: the Build carries on at its Playtest. */
  readonly toCheck?: string;
}

export type BuildResult =
  | { readonly ok: true; readonly source: string; readonly bundle: string; readonly about: Extract<RunResult, { ok: true }>["about"]; readonly builds: number; readonly typeFixes: number }
  | {
      readonly ok: false;
      readonly reason: string;
      /** How GenAI Studio failed, if that ended it. */
      readonly failure?: ModelFailure;
      /** True if the site's own check failed (the Playtest, not the Game). */
      readonly checkFailed?: true;
      readonly lastFile?: string;
      readonly builds: number;
      readonly typeFixes: number;
    };

export interface BuildOptions {
  /**
   * How the Build asks the model, for a Build or a type fix. The pipeline counts the ask and writes
   * it down before making it, and answers `undefined` instead when the Generation has used all its
   * asks.
   */
  readonly ask: (messages: readonly ChatMessage[], kind: BuildStep["kind"]) => Promise<Completion | undefined>;
  readonly playtest: PlaytestRunner;
  /** The first messages: buildMessages(concept), or a Revision's. */
  readonly first: readonly ChatMessage[];
  /** What a failed check goes back with, before the file: the Concept, or a Revision's request. */
  readonly context: string;
  /** What the Playtest also checks: a generated Game's Concept. None for a Revision of an Upload. */
  readonly expect?: Expect;
  /** Where to carry on from (a restart); the first Build if left out. */
  readonly from?: BuildProgress;
  /** Hears where the Build stands before each call to the model ("build") and each Playtest ("playtest"). */
  readonly onProgress?: (stage: "build" | "playtest", progress: BuildProgress) => void | Promise<void>;
  /** Hears each step, as it ends. */
  readonly onStep?: (step: BuildStep) => void | Promise<void>;
}

/** The two problems of an answer that holds no file. They are about the answer, not about any file's lines. */
export const NO_CODE = { stage: "source", message: "The answer has no code block. Answer with the whole file, in one TypeScript code block." } as const;
/** The model stopped for length before the file's end: its own problem, since "write it shorter" is what fixes it. */
export const CUT_OFF = {
  stage: "source",
  message: "The answer was cut off before the file's end: it was longer than one answer may be. Answer with the whole file again, in one TypeScript code block, and make it fit: think only briefly first, write nothing outside the code block, and keep the code and its comments short.",
} as const;

/**
 * Whether a problem is one of those two. By what it says, never by being the same object: after a
 * restart the problems are read back from the database, as copies.
 */
const noFile = (problem: CheckProblem) => problem.stage === "source" && (problem.message === NO_CODE.message || problem.message === CUT_OFF.message);

/** What goes to the model next: the first messages, or the last file with what its check found. */
function messagesFor(options: BuildOptions, progress: BuildProgress): readonly ChatMessage[] {
  if (progress.lastFile !== undefined) return fixMessages(options.context, progress.lastFile, progress.problems ?? [], options.expect !== undefined);
  // No file yet: the first messages, and if an answer came back with no code, a note saying so.
  if (progress.problems === undefined) return options.first;
  const cutOff = progress.problems.at(-1)?.message === CUT_OFF.message;
  return withNote(options.first, cutOff ? `Your last answer couldn't be used. ${CUT_OFF.message}` : "Your last answer had no code block. Answer with the whole file, in one TypeScript code block.");
}

/** Builds until the Playtest passes, or a cap ends it. */
export async function buildGame(options: BuildOptions): Promise<BuildResult> {
  const from = options.from ?? { builds: 1, typeFixes: 0 };
  // A file waiting for its check is also the last file the model wrote.
  let progress: BuildProgress = from.toCheck !== undefined && from.lastFile === undefined ? { ...from, lastFile: from.toCheck } : from;
  const kindOf = (at: BuildProgress): BuildStep["kind"] => (at.typeFixes === 0 ? "build" : "typeFix");
  const ended = (reason: string, cause?: ModelFailure | "checkFailed"): BuildResult => ({
    ok: false,
    reason,
    builds: progress.builds,
    typeFixes: progress.typeFixes,
    ...(cause === undefined ? {} : cause === "checkFailed" ? { checkFailed: true } : { failure: cause }),
    ...(progress.lastFile === undefined ? {} : { lastFile: progress.lastFile }),
  });
  for (;;) {
    const kind = kindOf(progress);
    // No code in the answer, unless a check below finds otherwise.
    let problems: readonly CheckProblem[] = [NO_CODE];
    if (progress.toCheck === undefined) {
      await options.onProgress?.("build", progress);
      const answer = await options.ask(messagesFor(options, progress), kind);
      if (answer === undefined) return ended("The Generation used all the asks of the AI it may make, before the Game passed its check.");
      if (!answer.ok) {
        await options.onStep?.({ kind, build: progress.builds, outcome: "modelFailed", problems: [] });
        return ended("GenAI Studio didn't answer.", answer.failure);
      }
      const code = longestCodeBlock(answer.text);
      if (code === undefined) {
        problems = [answer.cutOff === true ? CUT_OFF : NO_CODE];
        await options.onStep?.({ kind, build: progress.builds, outcome: "noCode", problems });
      } else {
        progress = { builds: progress.builds, typeFixes: progress.typeFixes, lastFile: code, toCheck: code };
      }
    }
    if (progress.toCheck !== undefined) {
      const code = progress.toCheck;
      await options.onProgress?.("playtest", progress);
      const result = await options.playtest.run(code, options.expect === undefined ? {} : { expect: options.expect });
      if (result.ok) {
        await options.onStep?.({ kind, build: progress.builds, outcome: "passed", problems: [] });
        return { ok: true, source: code, bundle: result.bundle, about: result.about, builds: progress.builds, typeFixes: progress.typeFixes };
      }
      if ("checkFailed" in result) {
        await options.onStep?.({ kind, build: progress.builds, outcome: "checkFailed", problems: result.problems });
        return ended("The site's check itself failed, not the Game.", "checkFailed");
      }
      problems = result.problems;
      await options.onStep?.({ kind, build: progress.builds, outcome: "problems", problems });
    }
    // Problems from playing use up a Build; the rest are a type fix, which doesn't. An answer with no
    // file (no code block, or cut off) is a type fix, and what the last file's check found still goes
    // back with it, with the latest such note alone.
    const [only] = problems;
    const sent = problems.length === 1 && only !== undefined && noFile(only) ? [...(progress.problems ?? []).filter((problem) => !noFile(problem)), only] : problems;
    const base = { ...(progress.lastFile === undefined ? {} : { lastFile: progress.lastFile }), problems: sent };
    if (problems.some((problem) => problem.stage === "play")) {
      if (progress.builds >= MAX_BUILDS) return ended(`The Game still failed its check after ${MAX_BUILDS} Builds.`);
      progress = { builds: progress.builds + 1, typeFixes: 0, ...base };
    } else {
      if (progress.typeFixes >= MAX_TYPE_FIXES_PER_BUILD) return ended(`The Game's code still had type errors after ${MAX_TYPE_FIXES_PER_BUILD} fixes in one Build.`);
      progress = { builds: progress.builds, typeFixes: progress.typeFixes + 1, ...base };
    }
  }
}

/** The first messages again, with a note at the end of the last: for an answer with no file yet to send back. */
function withNote(messages: readonly ChatMessage[], note: string): ChatMessage[] {
  const last = messages.at(-1);
  if (last === undefined) return [];
  return [...messages.slice(0, -1), { ...last, content: `${last.content}\n\n${note}` }];
}

// --- A Revision ------------------------------------------------------------------------------------

/** What a Revision's failed check goes back with: the Game's Concept, if it has one, and the Creator's request. */
export function revisionContext(concept: Concept | undefined, request: string): string {
  return `${concept === undefined ? "" : `${conceptText(concept)}\n\n`}The Creator asked for this change to their Game:\n${request}`;
}

/**
 * A Revision's first messages: the reference text, the Game's Concept if it has one, the Version's
 * code and the Creator's request, asking for the whole changed file. No example Game.
 */
export function revisionMessages(concept: Concept | undefined, source: string, request: string): ChatMessage[] {
  return [
    { role: "system", content: systemText(concept !== undefined) },
    {
      role: "user",
      content: `${revisionContext(concept, request)}\n\nThis is the Game's file as it stands:\n\n${fenced(source)}\n\nMake the change, and keep everything else as it is and working${concept === undefined ? "" : ", its phases and its Player count (about.players) included"}. Answer with the whole changed file, in one TypeScript code block.`,
    },
  ];
}

/** What a failed check goes back with for a Generation: its Concept. */
export function generationContext(concept: Concept): string {
  return conceptText(concept);
}
