// The Build, with the scripted model and the real Playtest in a child process:
// a Build that passes first time; type errors fixed without using a Build; a play failure using one;
// each cap ending it with a reason; and the skeleton type-checking against the SDK.
import { childProcessRunner, readExpect, type RunResult } from "@boilergames/playtest/client";
import { describe, expect, test } from "vitest";
import { buildGame, buildMessages, expectOf, fixMessages, generationContext, skeleton, type BuildProgress } from "./build.js";
import { CONCEPT_LIMITS, type Concept } from "./concept.js";
import { ScriptedModel, type ScriptedReply } from "./fake-model.js";
import { longestCodeBlock, type ChatMessage } from "./model.js";
import { MAX_BUILDS, MAX_TYPE_FIXES_PER_BUILD } from "./numbers.js";

const playtest = childProcessRunner();

/** A Concept (test data: never shown to a model). Two phases, points, 2 to 4 Players. */
const CONCEPT: Concept = {
  title: "Tap Vote",
  pitch: "Everyone taps; the third tap opens the vote, the sixth ends it.",
  players: { min: 2, max: 4 },
  phases: [
    { id: "write", name: "Tap */ to write", screen: "The taps so far", phone: "A Tap button", ends: "Three taps" },
    { id: "vote", name: "Tap to vote", screen: "The taps so far", phone: "A Tap button", ends: "Six taps" },
  ],
  scoring: { kind: "points", how: "A point per tap." },
  length: "A few seconds.",
  look: { colors: { background: "#101828", text: "#f8fafc", accent: "#f59e0b" }, font: "rounded", corners: "soft" },
};

/**
 * A file as the model might answer it, built on the skeleton's shape (test data: the model's side of
 * the conversation, never put in a prompt). Changed one way at a time.
 */
function answer(change: { top?: string; second?: string } = {}): string {
  const about = JSON.stringify({ title: CONCEPT.title, players: CONCEPT.players, look: CONCEPT.look });
  return `Here is the Game.

\`\`\`ts
import { defineGame, type Context, type ControllerView, type Player, type ScreenView, type Step } from "@boilergames/sdk/v1";
${change.top ?? ""}
type Phase = "write" | "vote";
interface State { readonly phase: Phase; readonly taps: number; readonly by: Readonly<Record<string, number>> }
type Action = { readonly type: "tap" };
export default defineGame<State, Action>({
  about: ${about},
  start(_ctx: Context): Step<State> { return { state: { phase: "write", taps: 0, by: {} } }; },
  onAction(state: State, player: Player, _action: Action, ctx: Context): Step<State> {
    const by = { ...state.by, [player.id]: (state.by[player.id] ?? 0) + 1 };
    const taps = state.taps + 1;
    if (taps >= 6) return { state: { ...state, taps, by }, end: { scores: Object.fromEntries(ctx.players.map((p) => [p.id, by[p.id] ?? 0])) } };
    return { state: { phase: taps >= 3 ? ${change.second ?? `"vote"`} : "write", taps, by } };
  },
  onLeave(state: State): Step<State> { return { state }; },
  screen(state: State): ScreenView { return { parts: [{ kind: "text", text: \`\${state.taps} taps\` }] }; },
  controller(): ControllerView<Action> { return { parts: [{ kind: "button", label: "Tap", action: { type: "tap" } }] }; },
});
\`\`\`
`;
}

const GOOD = answer();
const TYPE_ERROR = answer({ top: `const count: number = "three";` });
/** Never reaches the vote: a problem only playing finds, against the Concept. */
const PLAY_FAILURE = answer({ second: `"write"` });

/** Where a Build said it stood, as the pipeline writes it in the Generation's row: the stage, which Build, its type fixes. */
const stood = (heard: readonly (readonly [string, BuildProgress])[]) => heard.map(([stage, progress]) => [stage, progress.builds, progress.typeFixes]);

/**
 * A Build with the scripted model, every call counted against `calls` (the Generation's cap). What
 * the pipeline would write down is kept: `asked`, what each ask was for (its step's kind), and
 * `heard`, where the Build stood before each ask and each check (the Generation's row).
 */
function build(script: readonly ScriptedReply[], calls = 100) {
  const model = new ScriptedModel(script);
  const asked: string[] = [];
  const heard: [string, BuildProgress][] = [];
  const run = buildGame({
    ask: async (messages: readonly ChatMessage[], kind) => (model.calls.length >= calls ? undefined : (asked.push(kind), model.complete("key", messages))),
    playtest,
    first: buildMessages(CONCEPT),
    context: generationContext(CONCEPT),
    expect: expectOf(CONCEPT),
    onProgress: (stage, progress) => void heard.push([stage, progress]),
  });
  return { model, asked, heard, run };
}

describe("the Build", () => {
  test("passes first time: one call, one Build, the Playtest's bundle and about", async () => {
    const { model, asked, heard, run } = build([GOOD]);
    const result = await run;
    if (!result.ok) throw new Error(result.reason);
    expect(result).toMatchObject({ source: longestCodeBlock(GOOD), about: { title: "Tap Vote", players: { min: 2, max: 4 } } });
    expect(result.bundle).toMatch(/^var BoilerGamesGame = /);
    expect(model.calls).toHaveLength(1);
    expect(asked).toEqual(["build"]);
    expect(stood(heard)).toEqual([
      ["build", 1, 0],
      ["playtest", 1, 0],
    ]);
  });

  test("type errors are fixed without using up a Build, the problem going back with its line and the last file", async () => {
    const { model, asked, heard, run } = build([TYPE_ERROR, GOOD]);
    const result = await run;
    expect(result).toMatchObject({ ok: true, source: longestCodeBlock(GOOD) });
    expect(asked).toEqual(["build", "typeFix"]);
    expect(stood(heard)).toEqual([
      ["build", 1, 0],
      ["playtest", 1, 0],
      ["build", 1, 1],
      ["playtest", 1, 1],
    ]);
    const fix = model.calls[1]?.messages ?? [];
    expect(fix.map((message) => message.role)).toEqual(["system", "user"]);
    expect(fix[1]?.content).toContain(`"title": "Tap Vote"`);
    expect(fix[1]?.content).toContain(`const count: number = "three";`);
    expect(fix[1]?.content).toMatch(/- types, line 2 \(.*\): Type 'string' is not assignable to type 'number'\./);
  });

  test("a play failure uses up a Build, and goes back with the Concept's problem", async () => {
    const { model, asked, heard, run } = build([PLAY_FAILURE, GOOD]);
    const result = await run;
    expect(result).toMatchObject({ ok: true, source: longestCodeBlock(GOOD) });
    expect(asked).toEqual(["build", "build"]);
    expect(stood(heard)).toEqual([
      ["build", 1, 0],
      ["playtest", 1, 0],
      ["build", 2, 0],
      ["playtest", 2, 0],
    ]);
    expect(model.calls[1]?.messages[1]?.content).toContain(`- play: No simulated Match ever reached the phase "vote"`);
  });

  test("an answer with no code block goes back as a problem, and costs a type fix", async () => {
    const { model, asked, heard, run } = build(["I can't write that.", GOOD]);
    expect(await run).toMatchObject({ ok: true });
    expect(asked).toEqual(["build", "typeFix"]);
    // No file came, so nothing was checked the first time.
    expect(stood(heard)).toEqual([
      ["build", 1, 0],
      ["build", 1, 1],
      ["playtest", 1, 1],
    ]);
    expect(model.calls[1]?.messages.at(-1)?.content).toMatch(/Your last answer had no code block\. Answer with the whole file, in one TypeScript code block\.$/);
  });
});

describe("type fixes and Builds together", () => {
  test("an answer with no code after a file goes back with what that file's check found, and costs a type fix", async () => {
    const { model, asked, heard, run } = build([TYPE_ERROR, "Here it is, fixed.", GOOD]);
    expect(await run).toMatchObject({ ok: true });
    expect(asked).toEqual(["build", "typeFix", "typeFix"]);
    expect(stood(heard).at(-1)).toEqual(["playtest", 1, 2]);
    const third = model.calls[2]?.messages[1]?.content ?? "";
    expect(third).toContain(`const count: number = "three";`);
    expect(third).toMatch(/- types, line 2 \(.*\): Type 'string' is not assignable to type 'number'\.\n- source: The answer has no code block\./);
  });

  test("a play failure starts a new Build, with its type fixes counted afresh", async () => {
    const { asked, heard, run } = build([TYPE_ERROR, PLAY_FAILURE, TYPE_ERROR, GOOD]);
    expect(await run).toMatchObject({ ok: true, source: longestCodeBlock(GOOD) });
    expect(asked).toEqual(["build", "typeFix", "build", "typeFix"]);
    expect(stood(heard)).toEqual([
      ["build", 1, 0],
      ["playtest", 1, 0],
      ["build", 1, 1],
      ["playtest", 1, 1],
      ["build", 2, 0],
      ["playtest", 2, 0],
      ["build", 2, 1],
      ["playtest", 2, 1],
    ]);
  });
});

describe("carrying on from saved progress (a restart)", () => {
  test("it says where it stands before each call and each check, and carrying on from there asks exactly what it would have", async () => {
    const heard: [string, BuildProgress][] = [];
    const model = new ScriptedModel([TYPE_ERROR, GOOD]);
    const options = { playtest, first: buildMessages(CONCEPT), context: generationContext(CONCEPT), expect: expectOf(CONCEPT) };
    await buildGame({ ...options, ask: (messages) => model.complete("key", messages), onProgress: (stage, progress) => void heard.push([stage, progress]) });
    expect(stood(heard)).toEqual([
      ["build", 1, 0],
      ["playtest", 1, 0],
      ["build", 1, 1],
      ["playtest", 1, 1],
    ]);
    // As if the server restarted just before the second call: carry on from what was saved there.
    const saved = heard[2]?.[1];
    if (saved === undefined) throw new Error("no progress heard");
    const again = new ScriptedModel([GOOD]);
    const after: [string, BuildProgress][] = [];
    const result = await buildGame({ ...options, ask: (messages) => again.complete("key", messages), from: saved, onProgress: (stage, progress) => void after.push([stage, progress]) });
    expect(result).toMatchObject({ ok: true, source: longestCodeBlock(GOOD) });
    expect(stood(after)).toEqual([
      ["build", 1, 1],
      ["playtest", 1, 1],
    ]);
    expect(again.calls[0]?.messages).toEqual(model.calls[1]?.messages);
  });

  test("carrying on at a check runs the Playtest on the saved file without asking the model", async () => {
    const model = new ScriptedModel([]);
    const heard: [string, BuildProgress][] = [];
    const result = await buildGame({
      ask: (messages) => model.complete("key", messages),
      playtest,
      first: buildMessages(CONCEPT),
      context: generationContext(CONCEPT),
      expect: expectOf(CONCEPT),
      from: { builds: 2, typeFixes: 0, toCheck: longestCodeBlock(GOOD) ?? "" },
      onProgress: (stage, progress) => void heard.push([stage, progress]),
    });
    expect(result).toMatchObject({ ok: true, source: longestCodeBlock(GOOD) });
    expect(stood(heard)).toEqual([["playtest", 2, 0]]);
    expect(model.calls).toHaveLength(0);
  });
});

describe("what goes back to the model", () => {
  const options = { playtest, first: buildMessages(CONCEPT), context: generationContext(CONCEPT), expect: expectOf(CONCEPT) };
  const asking = (model: ScriptedModel) => (messages: readonly ChatMessage[]) => model.complete("key", messages);

  test("a problem carries the text of the line it is about: the model is shown the file without line numbers", async () => {
    const model = new ScriptedModel([TYPE_ERROR, GOOD]);
    expect(await buildGame({ ...options, ask: asking(model) })).toMatchObject({ ok: true });
    expect(model.calls[1]?.messages[1]?.content).toContain("- types, line 2 (`const count: number = \"three\";`): Type 'string' is not assignable to type 'number'.");
  });

  test("a line is quoted without its indent and cut short when long; a problem with no line, or a line the file doesn't have, is quoted nothing", () => {
    const file = `const a = 1;\n    const long = "${"x".repeat(300)}";\n\n`;
    const [, user] = fixMessages("The context.", file, [
      { stage: "types", message: "Too long.", line: 2 },
      { stage: "types", message: "No such line.", line: 9 },
      { stage: "types", message: "An empty line.", line: 3 },
      { stage: "play", message: "It never ends." },
    ]);
    expect(user?.content).toContain(`- types, line 2 (\`const long = "${"x".repeat(106)}...\`): Too long.`);
    expect(user?.content).toContain("- types, line 9: No such line.");
    expect(user?.content).toContain("- types, line 3: An empty line.");
    expect(user?.content).toContain("- play: It never ends.");
  });

  test("after a restart, a second answer with no code is told so once: the note is known by what it says, not by being the same object", async () => {
    const code = longestCodeBlock(TYPE_ERROR) ?? "";
    // As the pipeline reads it back from its rows: what the file's check found, then the no-code note, as copies.
    const from: BuildProgress = {
      builds: 1,
      typeFixes: 1,
      lastFile: code,
      problems: [
        { stage: "types", message: "Type 'string' is not assignable to type 'number'.", line: 2 },
        { stage: "source", message: "The answer has no code block. Answer with the whole file, in one TypeScript code block." },
      ],
    };
    const model = new ScriptedModel(["Still no code.", GOOD]);
    expect(await buildGame({ ...options, ask: asking(model), from })).toMatchObject({ ok: true });
    const second = model.calls[1]?.messages[1]?.content ?? "";
    expect(second.split("The answer has no code block.").length - 1).toBe(1);
    expect(second).toContain("Type 'string' is not assignable to type 'number'.");
  });

  test("an answer cut off for length goes back saying so, not as an answer with no code block, and costs a type fix", async () => {
    const half = GOOD.slice(0, 400);
    const model = new ScriptedModel([{ text: half, cutOff: true }, GOOD]);
    expect(await buildGame({ ...options, ask: asking(model) })).toMatchObject({ ok: true, source: longestCodeBlock(GOOD) });
    const second = model.calls[1]?.messages.at(-1)?.content ?? "";
    expect(second).toContain("was cut off");
    expect(second).not.toContain("no code block");
  });

  test("an answer cut off after a file goes back with what that file's check found, and that it was cut off", async () => {
    const model = new ScriptedModel([TYPE_ERROR, { text: GOOD.slice(0, 400), cutOff: true }, GOOD]);
    expect(await buildGame({ ...options, ask: asking(model) })).toMatchObject({ ok: true });
    const third = model.calls[2]?.messages[1]?.content ?? "";
    expect(third).toMatch(/Type 'string' is not assignable to type 'number'\.\n- source: The answer was cut off/);
    expect(third).not.toContain("no code block");
  });

  test("an answer cut off only after its whole file is checked as it is", async () => {
    const model = new ScriptedModel([{ text: `${GOOD}\nThis Game works because`, cutOff: true }]);
    expect(await buildGame({ ...options, ask: asking(model) })).toMatchObject({ ok: true, source: longestCodeBlock(GOOD) });
    expect(model.calls).toHaveLength(1);
  });
});

describe("each cap ends the Build with a reason", () => {
  test(`${MAX_BUILDS} Builds that fail in play`, async () => {
    const { model, heard, run } = build(Array(MAX_BUILDS + 2).fill(PLAY_FAILURE));
    const result = await run;
    expect(result).toMatchObject({ ok: false, reason: `The AI couldn't write a Game that passes its Playtest in ${MAX_BUILDS} Builds.` });
    expect(model.calls).toHaveLength(MAX_BUILDS);
    // Where it stood at the end, the last file it wrote with it: what the Generation's row keeps.
    expect(stood(heard).at(-1)).toEqual(["playtest", MAX_BUILDS, 0]);
    expect(heard.at(-1)?.[1].lastFile).toContain(`taps >= 3 ? "write"`);
  });

  test(`${MAX_TYPE_FIXES_PER_BUILD} type fixes in one Build`, async () => {
    const { model, heard, run } = build(Array(MAX_TYPE_FIXES_PER_BUILD + 3).fill(TYPE_ERROR));
    const result = await run;
    expect(result).toMatchObject({ ok: false, reason: `The AI couldn't write the Game's code without mistakes in ${1 + MAX_TYPE_FIXES_PER_BUILD} tries.` });
    expect(model.calls).toHaveLength(1 + MAX_TYPE_FIXES_PER_BUILD);
    expect(stood(heard).at(-1)).toEqual(["playtest", 1, MAX_TYPE_FIXES_PER_BUILD]);
  });

  // The tries of one Build can end on an answer with no file at all: the reason says that, not "mistakes".
  test("a Build whose last answer was cut off says so", async () => {
    const { run } = build([...Array(MAX_TYPE_FIXES_PER_BUILD).fill(TYPE_ERROR), { text: GOOD.slice(0, 400), cutOff: true }]);
    expect(await run).toMatchObject({ ok: false, reason: `The AI couldn't write the Game's code in ${1 + MAX_TYPE_FIXES_PER_BUILD} tries: its last answer was too long, and was cut off.` });
  });

  test("a Build whose last answer had no code says so", async () => {
    const { run } = build(Array(1 + MAX_TYPE_FIXES_PER_BUILD).fill("I'd rather not write code today."));
    expect(await run).toMatchObject({ ok: false, reason: `The AI couldn't write the Game's code in ${1 + MAX_TYPE_FIXES_PER_BUILD} tries: its last answer had no code.` });
  });

  test("the Generation's asks", async () => {
    const { model, run } = build(Array(10).fill(TYPE_ERROR), 3);
    expect(await run).toMatchObject({ ok: false, reason: "The AI has been asked as many times as it may be, and the Game still hadn't passed its Playtest." });
    expect(model.calls).toHaveLength(3);
  });

  test("a call that fails ends it, saying how", async () => {
    const { asked, heard, run } = build([{ failure: "rateLimited" }]);
    expect(await run).toMatchObject({ ok: false, reason: "GenAI Studio didn't answer.", failure: "rateLimited" });
    expect(asked).toEqual(["build"]);
    // Nothing came to check.
    expect(stood(heard)).toEqual([["build", 1, 0]]);
  });

  test("a check that itself failed ends it without blaming the Game", async () => {
    const broken = childProcessRunner({ command: [process.execPath, "-e", "process.exit(3)"], log: () => undefined });
    const model = new ScriptedModel([GOOD]);
    const result = await buildGame({ ask: (messages) => model.complete("key", messages), playtest: broken, first: buildMessages(CONCEPT), context: generationContext(CONCEPT) });
    expect(result).toMatchObject({ ok: false, reason: "The site's check itself failed, not the Game.", checkFailed: true });
  });
});

describe("the skeleton and the prompt", () => {
  test("the skeleton type-checks against the SDK, its only errors being the functions left to fill in", async () => {
    const source = skeleton(CONCEPT);
    const result: RunResult = await playtest.run(source);
    if (result.ok || "checkFailed" in result) throw new Error("expected the skeleton's empty functions to be type errors");
    const lines = source.split("\n");
    const functions = ["start", "onAction", "onLeave", "screen", "controller"].map((name) => lines.findIndex((line) => line.trimStart().startsWith(`${name}(`)) + 1);
    expect(result.problems).toEqual(functions.map((line) => ({ stage: "types", line, message: "A function whose declared type is neither 'undefined', 'void', nor 'any' must return a value." })));
  });

  test("the skeleton holds the Concept's phases, about and Look, and a phase name can't end its comment", () => {
    const source = skeleton(CONCEPT);
    expect(source).toContain(`type Phase = "write" | "vote";`);
    expect(source).toContain(`"title": "Tap Vote"`);
    expect(source).toContain(`"accent": "#f59e0b"`);
    expect(source).toContain("Tap * / to write");
  });

  test("the skeleton imports the Part types and says how to build a list of Parts, the commonest type errors in the first live eval", () => {
    const source = skeleton(CONCEPT);
    expect(source).toMatch(/^import \{[^}]*type ControllerPart[^}]*type ScreenPart[^}]*\} from "@boilergames\/sdk\/v1";/);
    expect(source).toContain("const parts: ScreenPart[] = []");
  });

  test("the prompt has the rules, the types, the Playtest's checks and the Concept, and no example Game", () => {
    const [system, user] = buildMessages(CONCEPT);
    expect(system?.content).toContain("function defineGame<State, Action");
    expect(system?.content).toContain("checks that every one of the Concept's phases is reached");
    // The rule a first Game most often breaks, in words: every phase in every Match, random Players, an end whatever they do.
    expect(system?.content).toContain("Every phase must happen in every Match");
    expect(system?.content).toContain("Players who act at random");
    expect(system?.content).toContain("must end whatever the Players do");
    // In words only: a timer the Players race shows on their phones too.
    expect(system?.content).toContain("When Players race a timer, show the timer Part on their phones as well as on the Screen");
    expect(user?.content).toContain(JSON.stringify(CONCEPT, null, 2));
    expect(user?.content).toContain(skeleton(CONCEPT));
    const everything = `${system?.content}\n${user?.content}`;
    for (const example of ["Best Word", "Allotments", "Scribble Pick", "Sum It Up", "Three Taps"]) expect(everything).not.toContain(example);
  });

  test("the largest Concept's checks fit what the Playtest takes", () => {
    const phases = Array.from({ length: CONCEPT_LIMITS.maxPhases }, (_, i) => ({ ...CONCEPT.phases[0]!, id: "abcdefghij"[i]!.repeat(CONCEPT_LIMITS.phaseId) }));
    const largest: Concept = { ...CONCEPT, phases, players: { min: CONCEPT_LIMITS.minPlayers, max: CONCEPT_LIMITS.maxPlayers } };
    expect(readExpect(expectOf(largest))).toEqual({ ok: true, expect: expectOf(largest) });
  });
});
