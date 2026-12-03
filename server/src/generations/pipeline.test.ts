// The pipeline, with the scripted model and a clock the test moves: a whole
// Generation from idea to a ready Version; a restart in each state carrying on; the queue's limits;
// the waits while GenAI Studio is busy, and failing as unavailable; a rejected key; cancelling in
// each state; and that a failed Generation leaves no Game.
import { childProcessRunner, type PlaytestRunner, type RunOptions, type RunResult } from "@boilergames/playtest/client";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createAccount } from "../db/accounts.js";
import { IN_MEMORY, openDatabase, type Database } from "../db/database.js";
import { countGames, createGame, createVersion, finishCheck, gamesOwnedBy, uploadTimesSince, versionsOf } from "../db/games.js";
import { saveKey } from "../db/genai-keys.js";
import { beginStep, createGeneration, endStep, generationById, moveGeneration, stepsOf, type Generation } from "../db/generations.js";
import { GAMES_PER_ACCOUNT } from "../games.js";
import type { Clock } from "../rooms.js";
import type { Concept } from "./concept.js";
import { ScriptedModel, type ScriptedReply } from "./fake-model.js";
import { keySecretFromBytes, SECRET_BYTES } from "./key-secret.js";
import type { ChatMessage, CompleteOptions, Completion, Model, ModelFailure } from "./model.js";
import { ASKS_LEFT_FOR_A_REDRAFT, CHECK_RETRIES, CHECK_RETRY_WAIT_MS, COMPLETION_TIMEOUT_MS, GENERATIONS_PER_DAY, MAX_ASKS, MAX_BUILDS, MAX_REQUEST_CHARS, MAX_WAITING_GENERATIONS, QUICK_FAILURE_MS, REVISIONS_PER_DAY, UNAVAILABLE_WAITS_MS } from "./numbers.js";
import { Pipeline, REASONS, redraftReason } from "./pipeline.js";
import { VERSIONS_PER_GAME } from "../games.js";

const keySecret = keySecretFromBytes(Buffer.alloc(SECRET_BYTES, 9));
const keyOf = (accountId: string) => `sk-test-${accountId}-0123456789`;

class FakeClock implements Clock {
  time = 1_800_000_000_000;
  readonly #timers: { at: number; run: () => void; live: boolean }[] = [];
  now = () => this.time;
  setTimeout = (run: () => void, ms: number) => {
    const timer = { at: this.time + ms, run, live: true };
    this.#timers.push(timer);
    return () => void (timer.live = false);
  };
  /** Moves time on, running each timer that comes due. */
  advance(ms: number): void {
    this.time += ms;
    for (const timer of this.#timers.filter((each) => each.live && each.at <= this.time)) {
      timer.live = false;
      timer.run();
    }
  }
}

/** The scripted model, with a gate: while held, every call waits until released (or given up). */
class GatedModel implements Model {
  readonly scripted: ScriptedModel;
  held = false;
  readonly #waiting: (() => void)[] = [];
  constructor(script: readonly ScriptedReply[] = [], respond?: (messages: readonly ChatMessage[]) => string | { readonly failure: ModelFailure; readonly timedOut?: true }) {
    this.scripted = new ScriptedModel(script, respond === undefined ? {} : { respond });
  }
  get calls() {
    return this.scripted.calls;
  }
  get waiting(): number {
    return this.#waiting.length;
  }
  async complete(key: string, messages: readonly ChatMessage[], options: CompleteOptions = {}): Promise<Completion> {
    if (this.held) await new Promise<void>((go) => (this.#waiting.push(go), options.signal?.addEventListener("abort", () => go(), { once: true })));
    return this.scripted.complete(key, messages, options);
  }
  release(): void {
    this.held = false;
    for (const go of this.#waiting.splice(0)) go();
  }
  checkKey(key: string) {
    return this.scripted.checkKey(key);
  }
}

const PASSED: RunResult = { ok: true, bundle: "var BoilerGamesGame = (function() {})();", about: { title: "Tap Vote", players: { min: 2, max: 4 } }, sdkVersion: "v1" };
const PLAY_PROBLEM: RunResult = { ok: false, problems: [{ stage: "play", message: "With 2 Players (seed 1): it never ends" }] };
const CHECK_FAILED: RunResult = { ok: false, checkFailed: true, problems: [{ stage: "play", message: "The check itself failed, not your Game. Try again in a minute." }] };

/** A Playtest that answers from a list (passing when it runs out), and can be held like the model. */
class FakePlaytest implements PlaytestRunner {
  readonly results: RunResult[] = [];
  readonly runs: { readonly source: string; readonly options: RunOptions | undefined }[] = [];
  held = false;
  running = 0;
  most = 0;
  readonly #waiting: (() => void)[] = [];
  async run(source: string, options?: RunOptions): Promise<RunResult> {
    this.runs.push({ source, options });
    this.running += 1;
    this.most = Math.max(this.most, this.running);
    if (this.held) await new Promise<void>((go) => this.#waiting.push(go));
    this.running -= 1;
    return this.results.shift() ?? PASSED;
  }
  release(): void {
    this.held = false;
    for (const go of this.#waiting.splice(0)) go();
  }
}

/** A Concept (test data: never shown to a model). */
const CONCEPT: Concept = {
  title: "Tap Vote",
  pitch: "Everyone taps; the third tap opens the vote, the sixth ends it.",
  players: { min: 2, max: 4 },
  phases: [
    { id: "write", name: "Tap to write", screen: "The taps so far", phone: "A Tap button", ends: "Three taps" },
    { id: "vote", name: "Tap to vote", screen: "The taps so far", phone: "A Tap button", ends: "Six taps" },
  ],
  scoring: { kind: "points", how: "A point per tap." },
  length: "A few seconds.",
  look: { colors: { background: "#101828", text: "#f8fafc", accent: "#f59e0b" }, font: "rounded", corners: "soft" },
};
const CONCEPT_ANSWER = JSON.stringify(CONCEPT);
/** Answers a Build's prompt with a file and a Concept's with the Concept. */
const ANSWER = (messages: readonly ChatMessage[]) => (messages[0]?.content.startsWith("You write party games") === true ? CODE_ANSWER : CONCEPT_ANSWER);
/** The model's file, for a fake Playtest: its text doesn't matter. */
const CODE_ANSWER = "```ts\n// the Game\n```";
/** A file that really works, for the real Playtest (test data: the model's side, never put in a prompt). */
const WORKING_GAME = `\`\`\`ts
import { defineGame, type Context, type ControllerView, type Player, type ScreenView, type Step } from "@boilergames/sdk/v1";
type Phase = "write" | "vote";
interface State { readonly phase: Phase; readonly taps: number; readonly by: Readonly<Record<string, number>> }
type Action = { readonly type: "tap" };
export default defineGame<State, Action>({
  about: ${JSON.stringify({ title: CONCEPT.title, players: CONCEPT.players, look: CONCEPT.look })},
  start(_ctx: Context): Step<State> { return { state: { phase: "write", taps: 0, by: {} } }; },
  onAction(state: State, player: Player, _action: Action, ctx: Context): Step<State> {
    const by = { ...state.by, [player.id]: (state.by[player.id] ?? 0) + 1 };
    const taps = state.taps + 1;
    if (taps >= 6) return { state: { ...state, taps, by }, end: { scores: Object.fromEntries(ctx.players.map((p) => [p.id, by[p.id] ?? 0])) } };
    return { state: { phase: taps >= 3 ? "vote" : "write", taps, by } };
  },
  onLeave(state: State): Step<State> { return { state }; },
  screen(state: State): ScreenView { return { parts: [{ kind: "text", text: \`\${state.taps} taps\` }] }; },
  controller(): ControllerView<Action> { return { parts: [{ kind: "button", label: "Tap", action: { type: "tap" } }] }; },
});
\`\`\``;

let db: Database;
let clock: FakeClock;
let playtest: FakePlaytest;
let logged: string[];
const pipelines: Pipeline[] = [];

function account(id: string): string {
  createAccount(db, { id, email: `${id}@purdue.edu`, createdAt: 1 });
  saveKey(db, id, { sealed: keySecret.seal(id, keyOf(id)), last4: "6789", savedAt: 1 });
  return id;
}

function pipeline(model: Model, runner: PlaytestRunner = playtest): Pipeline {
  const made = new Pipeline({ database: db, model, keySecret, playtest: runner, clock, log: (line) => logged.push(line) });
  pipelines.push(made);
  return made;
}

/** Waits for the pipeline's promises to settle, until `done` holds (or fails the test). */
async function until(done: () => boolean, what = "the condition"): Promise<void> {
  for (let i = 0; i < 2_000; i += 1) {
    if (done()) return;
    await new Promise((go) => setTimeout(go, i < 200 ? 0 : 10));
  }
  throw new Error(`timed out waiting for ${what}`);
}

const generation = (id: string): Generation => {
  const found = generationById(db, id);
  if (found === undefined) throw new Error(`no Generation ${id}`);
  return found;
};
const stateOf = (id: string) => generation(id).state;

function started(result: ReturnType<Pipeline["start"]>): string {
  if (!result.ok) throw new Error(result.error);
  return result.generation.id;
}

/** A Generation already in review, as if the AI had drafted its Concept. */
function inReview(accountId: string, id: string): string {
  createGeneration(db, { id, accountId, kind: "generation", idea: "an idea", state: "concept", at: Math.floor(clock.now() / 1000) });
  moveGeneration(db, id, ["concept"], "review", { concept: CONCEPT }, Math.floor(clock.now() / 1000));
  return id;
}

/**
 * Moves the clock past each wait for a busy or down GenAI Studio: the one after each call numbered in
 * `after` (1 for the first call the model gets).
 */
async function waitOut(model: GatedModel, id: string, after: readonly number[]): Promise<void> {
  for (const calls of after) {
    await until(() => model.calls.length === calls && generation(id).waiting !== null, `the wait after call ${calls}`);
    clock.advance((generation(id).waiting?.until ?? 0) * 1000 - clock.now());
  }
}

beforeEach(() => {
  db = openDatabase({ file: IN_MEMORY, log: () => undefined });
  clock = new FakeClock();
  playtest = new FakePlaytest();
  logged = [];
});

afterEach(async () => {
  for (const each of pipelines.splice(0)) each.stop();
});

describe("a whole Generation", () => {
  test("from idea to a ready Version, through the real Playtest: a Game of its account's, made by a Generation", async () => {
    const ada = account("ada");
    const model = new GatedModel([CONCEPT_ANSWER, WORKING_GAME]);
    const pipe = pipeline(model, childProcessRunner());
    const id = started(pipe.start(ada, "  A game where everyone taps.  "));
    await until(() => stateOf(id) === "review", "the Concept");
    expect(generation(id)).toMatchObject({ idea: "A game where everyone taps.", concept: CONCEPT, asks: 1 });
    expect(pipe.place(id)).toBeUndefined();

    expect(pipe.approve(ada, id)).toEqual({ ok: true });
    await until(() => stateOf(id) === "ready" || stateOf(id) === "failed", "the Build");
    const done = generation(id);
    expect(done).toMatchObject({ state: "ready", asks: 2, builds: 1, typeFixes: 0, reason: null });
    const games = gamesOwnedBy(db, ada);
    expect(games.map((game) => game.id)).toEqual([done.gameId]);
    const versions = db.prepare("SELECT id, number, made_by, state FROM versions WHERE game_id = ?").all(done.gameId);
    expect(versions).toEqual([{ id: done.versionId, number: 1, made_by: "generation", state: "ready" }]);
    expect(versionsOf(db, done.gameId ?? "")[0]?.about).toMatchObject({ title: "Tap Vote" });
    expect(stepsOf(db, id).map((step) => [step.kind, step.outcome])).toEqual([
      ["concept", "valid"],
      ["build", "answered"],
      ["playtest", "passed"],
    ]);
    // The Creator's own key, on every call.
    expect(model.calls.map((call) => call.key)).toEqual([keyOf(ada), keyOf(ada)]);
    // A Version the AI made isn't an Upload: it uses none of the Creator's Uploads for the hour or the day.
    expect(uploadTimesSince(db, ada, 0)).toEqual([]);
  });

  test("an answer cut off for length is its own outcome on the Track, for a Concept and for a file, and goes back saying so", async () => {
    const ada = account("ada");
    const model = new GatedModel([{ text: CONCEPT_ANSWER.slice(0, 80), cutOff: true }, CONCEPT_ANSWER, { text: "```ts\n// half the Ga", cutOff: true }, CODE_ANSWER]);
    const pipe = pipeline(model);
    const id = started(pipe.start(ada, "A game where everyone taps."));
    await until(() => stateOf(id) === "review", "the Concept");
    expect(pipe.approve(ada, id)).toEqual({ ok: true });
    await until(() => stateOf(id) === "ready" || stateOf(id) === "failed", "the Build");
    expect(generation(id)).toMatchObject({ state: "ready", asks: 4 });
    expect(stepsOf(db, id).map((step) => [step.kind, step.outcome])).toEqual([
      ["concept", "cutOff"],
      ["concept", "valid"],
      ["build", "cutOff"],
      ["typeFix", "answered"],
      ["playtest", "passed"],
    ]);
    for (const call of [1, 3]) {
      const back = model.calls[call]?.messages.at(-1)?.content ?? "";
      expect(back).toContain("was cut off");
      expect(back).not.toMatch(/no code block|JSON can't be read/);
    }
  });

  test("each ask is counted and written down before its call is made", async () => {
    const ada = account("ada");
    const seen: number[] = [];
    let id = "";
    const model = new GatedModel([], () => {
      seen.push(generation(id).asks);
      return seen.length === 1 ? CONCEPT_ANSWER : CODE_ANSWER;
    });
    const pipe = pipeline(model);
    id = started(pipe.start(ada, "taps"));
    await until(() => stateOf(id) === "review");
    pipe.approve(ada, id);
    await until(() => stateOf(id) === "ready");
    expect(seen).toEqual([1, 2]);
  });

  test("a failed Build sends the problems back, and a play failure uses a Build", async () => {
    const ada = account("ada");
    playtest.results.push(PLAY_PROBLEM);
    const model = new GatedModel([CODE_ANSWER, CODE_ANSWER]);
    const pipe = pipeline(model);
    const id = inReview(ada, "g1");
    pipe.approve(ada, id);
    await until(() => stateOf(id) === "ready");
    expect(generation(id)).toMatchObject({ builds: 2, asks: 2 });
    expect(model.calls[1]?.messages[1]?.content).toContain("- play: With 2 Players (seed 1): it never ends");
    expect(playtest.runs[0]?.options).toEqual({ expect: { phases: ["write", "vote"], scoring: true, players: { min: 2, max: 4 } } });
  });
});

/** An uploaded Game of `accountId`'s, with one ready Version of `source`. Its Game and Version ids. */
function uploaded(accountId: string, id: string, source = "// an uploaded Game\n"): { gameId: string; versionId: string } {
  createGame(db, { id, ownerId: accountId, createdAt: 1 });
  createVersion(db, { id: `${id}-v1`, gameId: id, source, createdAt: 1 });
  finishCheck(db, `${id}-v1`, { ok: true, bundle: "//", about: { title: "Uploaded", players: { min: 1, max: 4 } } }, 1);
  return { gameId: id, versionId: `${id}-v1` };
}

const madeBy = (gameId: string) => db.prepare("SELECT number, made_by FROM versions WHERE game_id = ? ORDER BY number").all(gameId);

describe("a Revision: a change to a ready Version", () => {
  test("of a Game a Generation made: a new Version made by a Revision, checked against the Game's Concept, and not published", async () => {
    const ada = account("ada");
    const pipe = pipeline(new GatedModel([], ANSWER));
    const id = inReview(ada, "g1");
    pipe.approve(ada, id);
    await until(() => stateOf(id) === "ready");
    const { gameId, versionId } = generation(id) as { gameId: string; versionId: string };

    const model = new GatedModel([CODE_ANSWER]);
    const revising = pipeline(model);
    const revised = revising.revise(ada, gameId, versionId, "  Make the vote longer.  ");
    if (!revised.ok) throw new Error(revised.error);
    expect(revised.generation).toMatchObject({ kind: "revision", state: "build", idea: "Make the vote longer.", gameId, baseVersionId: versionId, concept: CONCEPT });
    await until(() => stateOf(revised.generation.id) === "ready");
    expect(madeBy(gameId)).toEqual([
      { number: 1, made_by: "generation" },
      { number: 2, made_by: "revision" },
    ]);
    expect(db.prepare("SELECT published_version_id FROM games WHERE id = ?").get(gameId)).toEqual({ published_version_id: null });
    expect(playtest.runs.at(-1)?.options).toEqual({ expect: { phases: ["write", "vote"], scoring: true, players: { min: 2, max: 4 } } });
    const asked = model.calls[0]?.messages[1]?.content ?? "";
    expect(asked).toContain("Make the vote longer.");
    expect(asked).toContain("// the Game");
    expect(asked).toContain('"title": "Tap Vote"');
  });

  test("of an uploaded Game: no Concept, so its Playtest checks none, and the AI isn't told it will", async () => {
    const ada = account("ada");
    const { gameId, versionId } = uploaded(ada, "up", "// Ada's own code\n");
    const model = new GatedModel([CODE_ANSWER]);
    const pipe = pipeline(model);
    const revised = pipe.revise(ada, gameId, versionId, "Add a timer.");
    if (!revised.ok) throw new Error(revised.error);
    await until(() => stateOf(revised.generation.id) === "ready");
    expect(playtest.runs.at(-1)?.options).toEqual({});
    expect(model.calls[0]?.messages[0]?.content).not.toContain("Concept");
    expect(model.calls[0]?.messages[1]?.content).toContain("// Ada's own code");
    expect(madeBy(gameId)).toEqual([
      { number: 1, made_by: "upload" },
      { number: 2, made_by: "revision" },
    ]);
  });

  test("of a Version the Creator uploaded to a Game the AI made: their design now, so no Concept checks", async () => {
    const ada = account("ada");
    const pipe = pipeline(new GatedModel([], ANSWER));
    const id = inReview(ada, "g1");
    pipe.approve(ada, id);
    await until(() => stateOf(id) === "ready");
    const gameId = generation(id).gameId ?? "";
    createVersion(db, { id: "ada-upload", gameId, source: "// uploaded over it\n", createdAt: 5 });
    finishCheck(db, "ada-upload", { ok: true, bundle: "//", about: { title: "Mine", players: { min: 1, max: 8 } } }, 5);
    const revised = pipe.revise(ada, gameId, "ada-upload", "Faster.");
    if (!revised.ok) throw new Error(revised.error);
    expect(revised.generation.concept).toBeNull();
    await until(() => stateOf(revised.generation.id) === "ready");
    expect(playtest.runs.at(-1)?.options).toEqual({});
    // The Version it changed is what its changes are shown against.
    expect(versionsOf(db, gameId)[0]).toMatchObject({ number: 3, madeBy: "revision", revisedFrom: "ada-upload" });
  });

  test("a Revision of a Revision is held to what the Version it changes was: the Concept after the AI's Versions, none after an upload", async () => {
    const ada = account("ada");
    const pipe = pipeline(new GatedModel([], ANSWER));
    const id = inReview(ada, "g1");
    pipe.approve(ada, id);
    await until(() => stateOf(id) === "ready");
    const gameId = generation(id).gameId ?? "";
    const revise = async (versionId: string) => {
      const revised = pipe.revise(ada, gameId, versionId, "Again.");
      if (!revised.ok) throw new Error(revised.error);
      await until(() => stateOf(revised.generation.id) === "ready");
      return generation(revised.generation.id);
    };
    // From the AI's Version, and again from that Revision: the Concept both times.
    const first = await revise(generation(id).versionId ?? "");
    expect(first.concept).toEqual(CONCEPT);
    expect((await revise(first.versionId ?? "")).concept).toEqual(CONCEPT);
    // From an upload, and again from that Revision: none either time.
    createVersion(db, { id: "ada-upload", gameId, source: "// uploaded\n", createdAt: 5 });
    finishCheck(db, "ada-upload", { ok: true, bundle: "//", about: { title: "Mine", players: { min: 1, max: 8 } } }, 5);
    const fromUpload = await revise("ada-upload");
    expect(fromUpload.concept).toBeNull();
    expect((await revise(fromUpload.versionId ?? "")).concept).toBeNull();
    expect(playtest.runs.at(-1)?.options).toEqual({});
  });

  test("a failed one leaves the Game as it was", async () => {
    const ada = account("ada");
    const { gameId, versionId } = uploaded(ada, "up");
    playtest.results.push(...Array(MAX_BUILDS).fill(PLAY_PROBLEM));
    const pipe = pipeline(new GatedModel([], () => CODE_ANSWER));
    const revised = pipe.revise(ada, gameId, versionId, "Break it.");
    if (!revised.ok) throw new Error(revised.error);
    await until(() => stateOf(revised.generation.id) === "failed");
    expect(madeBy(gameId)).toEqual([{ number: 1, made_by: "upload" }]);
  });

  test("its limits: the Creator's own ready Version, a request of 1 to 1,000 characters, one at a time, and 10 a day", async () => {
    const [ada, bo] = ["ada", "bo"].map(account) as [string, string];
    const { gameId, versionId } = uploaded(ada, "up");
    createVersion(db, { id: "checking", gameId, source: "//", createdAt: 2 });
    const model = new GatedModel([], () => ({ failure: "keyRejected" }));
    const pipe = pipeline(model);
    expect(pipe.revise(bo, gameId, versionId, "Mine now.")).toMatchObject({ ok: false, status: 404 });
    const other = uploaded(ada, "other");
    expect(pipe.revise(ada, gameId, other.versionId, "Not this Game's.")).toMatchObject({ ok: false, status: 404 });
    expect(pipe.revise(ada, gameId, "checking", "Change it.")).toMatchObject({ ok: false, status: 409 });
    expect(pipe.revise(ada, gameId, versionId, " ")).toMatchObject({ ok: false, status: 400 });
    expect(pipe.revise(ada, gameId, versionId, "x".repeat(MAX_REQUEST_CHARS + 1))).toMatchObject({ ok: false, status: 400 });
    model.held = true;
    const first = pipe.revise(ada, gameId, versionId, "One.");
    expect(first.ok).toBe(true);
    expect(pipe.revise(ada, gameId, versionId, "Two at once.")).toMatchObject({ ok: false, status: 409 });
    model.release();
    for (let n = 1; n < REVISIONS_PER_DAY; n += 1) {
      await until(() => !db.prepare("SELECT 1 FROM generations WHERE state IN ('build', 'playtest')").get());
      expect(pipe.revise(ada, gameId, versionId, `Change ${n}.`).ok).toBe(true);
    }
    await until(() => !db.prepare("SELECT 1 FROM generations WHERE state IN ('build', 'playtest')").get());
    expect(pipe.revise(ada, gameId, versionId, "One too many.")).toMatchObject({ ok: false, status: 429 });
  });

  test(`a Game with ${VERSIONS_PER_GAME} Versions takes no more, and a Revision under way when it gets there ends before its next call`, async () => {
    const ada = account("ada");
    const { gameId, versionId } = uploaded(ada, "up");
    const model = new GatedModel([], () => CODE_ANSWER);
    const pipe = pipeline(model);
    playtest.results.push({ ok: false, problems: [{ stage: "types", message: "Type 'string' is not assignable to type 'number'.", line: 1 }] });
    playtest.held = true;
    const revised = pipe.revise(ada, gameId, versionId, "Change.");
    if (!revised.ok) throw new Error(revised.error);
    await until(() => playtest.running === 1);
    for (let n = 2; n <= VERSIONS_PER_GAME; n += 1) createVersion(db, { id: `fill-${n}`, gameId, source: "//", createdAt: n });
    playtest.release();
    await until(() => stateOf(revised.generation.id) === "failed");
    expect(generation(revised.generation.id)).toMatchObject({ reason: REASONS.tooManyVersions, asks: 1 });
    expect(pipe.revise(ada, gameId, versionId, "Again.")).toEqual({ ok: false, status: 409, error: REASONS.tooManyVersions });
  });

  test("carried on after a restart, from its Build", async () => {
    const ada = account("ada");
    const { gameId, versionId } = uploaded(ada, "up");
    const first = new GatedModel([], () => CODE_ANSWER);
    first.held = true;
    const before = pipeline(first);
    const revised = before.revise(ada, gameId, versionId, "Add a timer.");
    if (!revised.ok) throw new Error(revised.error);
    await until(() => first.waiting === 1);
    before.stop();
    await before.settled();
    pipeline(new GatedModel([CODE_ANSWER]));
    await until(() => stateOf(revised.generation.id) === "ready");
    expect(madeBy(gameId)).toHaveLength(2);
  });
});

describe("a Concept sent back for a new draft", () => {
  test("is drafted again from the idea, the Concept sent back and the Creator's note; the note goes once drafted", async () => {
    const ada = account("ada");
    const model = new GatedModel([JSON.stringify({ ...CONCEPT, title: "Tap Vote Two" })]);
    const pipe = pipeline(model);
    const id = inReview(ada, "g1");
    expect(pipe.redraft(ada, id, "  Give it a better name.  ")).toEqual({ ok: true });
    await until(() => stateOf(id) === "review");
    expect(generation(id)).toMatchObject({ concept: { title: "Tap Vote Two" }, note: null });
    const asked = model.calls[0]?.messages.map((message) => message.content).join("\n") ?? "";
    expect(asked).toContain("Give it a better name.");
    expect(asked).toContain('"title": "Tap Vote"');
  });

  test("a redraft that never comes out usable goes back to review with the Concept the Creator sent back", async () => {
    const ada = account("ada");
    const pipe = pipeline(new GatedModel([], () => "no Concept here"));
    const id = inReview(ada, "g1");
    pipe.redraft(ada, id, "Shorter, please.");
    await until(() => stateOf(id) === "review" && stepsOf(db, id).length === 3);
    expect(generation(id)).toMatchObject({ state: "review", concept: CONCEPT, note: null, reason: redraftReason("invalid") });
    expect(stepsOf(db, id).map((step) => step.outcome)).toEqual(["invalid", "invalid", "invalid"]);
    // The reason goes when the Creator acts on the Concept again.
    expect(pipe.editConcept(ada, id, CONCEPT)).toEqual({ ok: true });
    expect(generation(id).reason).toBeNull();
  });

  test.each([
    ["GenAI Studio refusing the key", [{ failure: "keyRejected" }] as ScriptedReply[], "keyRejected"],
    ["a call whose time ran out", [{ failure: "unavailable", timedOut: true }] as ScriptedReply[], "unavailable"],
    ["a bug of the site's", [() => { throw new Error("a bug of the site's"); }] as ScriptedReply[], "site"],
  ] as const)("a redraft that fails for %s goes back to review with the Concept sent back, saying why; approving clears the reason", async (_what, script, why) => {
    const ada = account("ada");
    const pipe = pipeline(new GatedModel([...script], ANSWER));
    const id = inReview(ada, "g1");
    const edited = { ...CONCEPT, title: "Mine" };
    pipe.redraft(ada, id, "A private note.", edited);
    await until(() => stateOf(id) !== "concept");
    expect(generation(id)).toMatchObject({ state: "review", concept: edited, note: null, reason: redraftReason(why) });
    expect(pipe.approve(ada, id)).toEqual({ ok: true });
    expect(generation(id).reason).toBeNull();
    await until(() => stateOf(id) === "ready");
  });

  test("a redraft whose key is gone goes back to review, saying to save it again", async () => {
    const ada = account("ada");
    const pipe = pipeline(new GatedModel([], ANSWER));
    const id = inReview(ada, "g1");
    db.prepare("DELETE FROM genai_keys WHERE account_id = ?").run(ada);
    pipe.redraft(ada, id, "Again.");
    await until(() => stateOf(id) !== "concept");
    expect(generation(id)).toMatchObject({ state: "review", concept: CONCEPT, note: null, reason: redraftReason("noKey"), asks: 0 });
  });

  test("the Creator's edits go with the note, so the AI redrafts from them", async () => {
    const ada = account("ada");
    const model = new GatedModel([CONCEPT_ANSWER]);
    const pipe = pipeline(model);
    const id = inReview(ada, "g1");
    expect(pipe.redraft(ada, id, "More phases.", { ...CONCEPT, title: "My Edit" })).toEqual({ ok: true });
    await until(() => stateOf(id) === "review");
    expect(model.calls[0]?.messages.map((message) => message.content).join("\n")).toContain('"title": "My Edit"');
  });

  test(`a redraft is refused when fewer than ${ASKS_LEFT_FOR_A_REDRAFT} asks are left, too few for a draft and a Build: approve or cancel`, () => {
    const ada = account("ada");
    const pipe = pipeline(new GatedModel([], () => CONCEPT_ANSWER));
    const id = inReview(ada, "g1");
    db.prepare("UPDATE generations SET model_calls = ? WHERE id = ?").run(MAX_ASKS - ASKS_LEFT_FOR_A_REDRAFT + 1, id);
    expect(pipe.redraft(ada, id, "Again.")).toEqual({
      ok: false,
      status: 409,
      error: `The AI may be asked only ${ASKS_LEFT_FOR_A_REDRAFT - 1} more times for this Game: too few for a new draft and then writing the Game. Approve this Concept, or cancel it.`,
    });
    expect(generation(id)).toMatchObject({ state: "review", note: null });
    db.prepare("UPDATE generations SET model_calls = ? WHERE id = ?").run(MAX_ASKS - ASKS_LEFT_FOR_A_REDRAFT, id);
    expect(pipe.redraft(ada, id, "Again.")).toEqual({ ok: true });
  });

  test("a redraft that runs out of asks (restarts repeated them, say) goes back to review with the Concept the Creator sent back", async () => {
    const ada = account("ada");
    const model = new GatedModel(["no Concept here"], () => CONCEPT_ANSWER);
    model.held = true;
    const pipe = pipeline(model);
    const id = inReview(ada, "g1");
    pipe.redraft(ada, id, "Again.");
    await until(() => model.waiting === 1, "the first call, held");
    // As if restarts had repeated its asks: none is left after the one under way.
    db.prepare("UPDATE generations SET model_calls = ? WHERE id = ?").run(MAX_ASKS, id);
    model.release();
    await until(() => stateOf(id) !== "concept");
    expect(model.calls).toHaveLength(1);
    expect(generation(id)).toMatchObject({ state: "review", concept: CONCEPT, note: null, reason: redraftReason("asksUsed"), asks: MAX_ASKS });
  });

  test("a redraft GenAI Studio is too busy for goes back to review with the Concept the Creator sent back, having used one ask", async () => {
    const ada = account("ada");
    const model = new GatedModel([], () => ({ failure: "rateLimited" }));
    const pipe = pipeline(model);
    const id = inReview(ada, "g1");
    pipe.redraft(ada, id, "Again.");
    await waitOut(model, id, [1, 2, 3, 4]);
    await until(() => stateOf(id) !== "concept");
    expect(model.calls).toHaveLength(UNAVAILABLE_WAITS_MS.length + 1);
    expect(generation(id)).toMatchObject({ state: "review", concept: CONCEPT, note: null, reason: redraftReason("unavailable"), asks: 1 });
  });

  test("a redraft cancelled before it is drafted keeps no note", async () => {
    const ada = account("ada");
    const model = new GatedModel([], () => CONCEPT_ANSWER);
    model.held = true;
    const pipe = pipeline(model);
    const id = inReview(ada, "g1");
    pipe.redraft(ada, id, "A private note.");
    await until(() => model.waiting === 1);
    pipe.cancel(ada, id);
    await pipe.settled();
    expect(generation(id)).toMatchObject({ state: "cancelled", note: null });
  });

  test("edits the Creator makes in review are checked, and saved only if they pass", () => {
    const ada = account("ada");
    const pipe = pipeline(new GatedModel());
    const id = inReview(ada, "g1");
    expect(pipe.editConcept(ada, id, { ...CONCEPT, players: { min: 5, max: 2 } })).toMatchObject({ ok: false, status: 400, problems: ["players.min must not be more than players.max."] });
    expect(pipe.editConcept(ada, id, { ...CONCEPT, title: "Edited" })).toEqual({ ok: true });
    expect(generation(id).concept).toMatchObject({ title: "Edited" });
    expect(pipe.editConcept("bo", id, CONCEPT)).toMatchObject({ ok: false, status: 404 });
  });
});

describe("the site's own check failing", () => {
  test(`is made again up to ${CHECK_RETRIES} more times, ${CHECK_RETRY_WAIT_MS / 1000} seconds apart, without asking the model again; a pass carries on`, async () => {
    const ada = account("ada");
    playtest.results.push(...Array(CHECK_RETRIES).fill(CHECK_FAILED));
    const model = new GatedModel([], () => CODE_ANSWER);
    const pipe = pipeline(model);
    const id = inReview(ada, "g1");
    pipe.approve(ada, id);
    for (let n = 1; n <= CHECK_RETRIES; n += 1) {
      await until(() => playtest.runs.length === n);
      clock.advance(CHECK_RETRY_WAIT_MS - 1);
      await new Promise((go) => setTimeout(go, 5));
      expect(playtest.runs).toHaveLength(n);
      clock.advance(1);
    }
    await until(() => stateOf(id) === "ready");
    expect(model.calls).toHaveLength(1);
    expect(stepsOf(db, id).map((step) => step.outcome)).toEqual(["answered", ...Array(CHECK_RETRIES).fill("checkFailed"), "passed"]);
  });

  test(`failing ${CHECK_RETRIES + 1} times fails the Generation, saying it can't be tried again`, async () => {
    const ada = account("ada");
    playtest.results.push(...Array(CHECK_RETRIES + 1).fill(CHECK_FAILED));
    const pipe = pipeline(new GatedModel([], () => CODE_ANSWER));
    const id = inReview(ada, "g1");
    pipe.approve(ada, id);
    for (let n = 1; n <= CHECK_RETRIES; n += 1) {
      await until(() => playtest.runs.length === n);
      clock.advance(CHECK_RETRY_WAIT_MS);
    }
    await until(() => stateOf(id) === "failed");
    expect(generation(id)).toMatchObject({ reason: REASONS.checkFailed, gameId: null });
    expect(REASONS.checkFailed).toContain("can't be tried again");
    // The Playtest's own "try again" message is never shown beside it.
    expect(stepsOf(db, id).filter((step) => step.kind === "playtest").map((step) => [step.outcome, step.problems])).toEqual(Array(CHECK_RETRIES + 1).fill(["checkFailed", null]));
    expect(playtest.runs).toHaveLength(CHECK_RETRIES + 1);
  });

  test("a Generation cancelled while it waits to check again isn't checked again", async () => {
    const ada = account("ada");
    playtest.results.push(CHECK_FAILED);
    const pipe = pipeline(new GatedModel([], () => CODE_ANSWER));
    const id = inReview(ada, "g1");
    pipe.approve(ada, id);
    await until(() => playtest.runs.length === 1 && stepsOf(db, id).at(-1)?.outcome === "checkFailed");
    pipe.cancel(ada, id);
    clock.advance(CHECK_RETRY_WAIT_MS);
    await pipe.settled();
    expect(stateOf(id)).toBe("cancelled");
    expect(playtest.runs).toHaveLength(1);
  });
});

describe("a failed Generation leaves no Game", () => {
  test(`every Build failing in play, ${MAX_BUILDS} times: failed, with the reason, and no Game or Version`, async () => {
    const ada = account("ada");
    playtest.results.push(...Array(MAX_BUILDS).fill(PLAY_PROBLEM));
    const pipe = pipeline(new GatedModel([], () => CODE_ANSWER));
    const id = inReview(ada, "g1");
    pipe.approve(ada, id);
    await until(() => stateOf(id) === "failed");
    expect(generation(id)).toMatchObject({ reason: `The AI couldn't write a Game that passes its Playtest in ${MAX_BUILDS} Builds.`, gameId: null, versionId: null });
    expect(countGames(db, ada)).toBe(0);
    expect(db.prepare("SELECT count(*) AS n FROM versions").get()?.["n"]).toBe(0);
  });

  test("an idea whose Concepts are all invalid", async () => {
    const ada = account("ada");
    const pipe = pipeline(new GatedModel([], () => "no Concept here"));
    const id = started(pipe.start(ada, "taps"));
    await until(() => stateOf(id) === "failed");
    expect(generation(id).reason).toBe("The AI couldn't write a usable Concept in 3 tries.");
    expect(countGames(db, ada)).toBe(0);
  });

  test("the Generation's asks, all used", async () => {
    const ada = account("ada");
    const pipe = pipeline(new GatedModel([], () => "no code here"));
    const id = inReview(ada, "g1");
    db.prepare("UPDATE generations SET model_calls = ? WHERE id = ?").run(MAX_ASKS - 2, id);
    pipe.approve(ada, id);
    await until(() => stateOf(id) === "failed");
    expect(generation(id)).toMatchObject({ asks: MAX_ASKS, reason: "The AI has been asked as many times as it may be, and the Game still hadn't passed its Playtest." });
  });
});

describe("GenAI Studio busy, down, or refusing the key", () => {
  test(`busy: waits ${UNAVAILABLE_WAITS_MS.map((ms) => ms / 1000).join(", ")} seconds, showing why and until when, then fails as unavailable`, async () => {
    const ada = account("ada");
    const model = new GatedModel([], () => ({ failure: "rateLimited" }));
    const pipe = pipeline(model);
    const id = started(pipe.start(ada, "taps"));
    for (const [n, ms] of UNAVAILABLE_WAITS_MS.entries()) {
      await until(() => generation(id).waiting !== null && model.calls.length === n + 1, `wait ${n + 1}`);
      expect(generation(id).waiting).toEqual({ why: "rateLimited", until: Math.floor((clock.now() + ms) / 1000) });
      clock.advance(ms - 1);
      await new Promise((go) => setTimeout(go, 5));
      expect(model.calls).toHaveLength(n + 1);
      clock.advance(1);
    }
    await until(() => stateOf(id) === "failed");
    // Five calls, one ask: the calls made again were part of it.
    expect(model.calls).toHaveLength(UNAVAILABLE_WAITS_MS.length + 1);
    expect(generation(id)).toMatchObject({ reason: REASONS.unavailable, waiting: null, asks: 1 });
  });

  test("down, then back: the notice goes as the call is made again, and the Generation carries on", async () => {
    const ada = account("ada");
    const model = new GatedModel([{ failure: "unavailable" }, CONCEPT_ANSWER]);
    const pipe = pipeline(model);
    const id = started(pipe.start(ada, "taps"));
    await until(() => generation(id).waiting?.why === "unavailable");
    model.held = true;
    clock.advance(UNAVAILABLE_WAITS_MS[0]);
    await until(() => model.waiting === 1, "the call made again");
    expect(generation(id).waiting).toBeNull();
    model.release();
    await until(() => stateOf(id) === "review");
  });

  test("a call whose time ran out, as the model says it, isn't made again: the Generation fails as unavailable", async () => {
    const ada = account("ada");
    const model = new GatedModel([{ failure: "unavailable", timedOut: true }, CONCEPT_ANSWER]);
    const pipe = pipeline(model);
    const id = started(pipe.start(ada, "taps"));
    await until(() => stateOf(id) === "failed");
    expect(generation(id)).toMatchObject({ reason: REASONS.unavailable, asks: 1, waiting: null });
    expect(stepsOf(db, id).map((step) => step.outcome)).toEqual(["timedOut"]);
    expect(model.calls[0]?.timeoutMs).toBe(COMPLETION_TIMEOUT_MS);
  });

  /** A model whose every call fails as unavailable after `ms` on the test's clock, keeping each call's time limit. */
  const failingAfter = (ms: number, limits: number[], failure: ModelFailure = "unavailable"): Model => ({
    async complete(_key, _messages, options: CompleteOptions = {}) {
      limits.push(options.timeoutMs ?? -1);
      clock.advance(ms);
      return { ok: false, failure };
    },
    checkKey: async () => "valid",
  });

  test(`a call that failed only after more than ${QUICK_FAILURE_MS / 1000} seconds (a gateway giving up, say) isn't made again`, async () => {
    const ada = account("ada");
    const limits: number[] = [];
    const pipe = pipeline(failingAfter(QUICK_FAILURE_MS + 1, limits));
    const id = started(pipe.start(ada, "taps"));
    await until(() => stateOf(id) === "failed");
    expect(limits).toHaveLength(1);
    expect(generation(id)).toMatchObject({ reason: REASONS.unavailable, asks: 1, waiting: null });
  });

  test("an ask has no time cap of its own: every call in it gets the whole time one call may take", async () => {
    const ada = account("ada");
    const limits: number[] = [];
    // Each call fails quickly, after 50 seconds, so each is made again after its wait.
    const pipe = pipeline(failingAfter(50_000, limits));
    const id = started(pipe.start(ada, "taps"));
    for (const [n, ms] of UNAVAILABLE_WAITS_MS.entries()) {
      await until(() => limits.length === n + 1 && generation(id).waiting !== null, `wait ${n + 1}`);
      clock.advance(ms);
    }
    await until(() => stateOf(id) === "failed");
    expect(limits).toEqual(Array(UNAVAILABLE_WAITS_MS.length + 1).fill(COMPLETION_TIMEOUT_MS));
    expect(generation(id)).toMatchObject({ reason: REASONS.unavailable, asks: 1, waiting: null });
  });

  test("calls made again while GenAI Studio is busy or down use no asks: a Generation with two asks left that meets 8 of them still ends ready", async () => {
    const ada = account("ada");
    const busy = { failure: "rateLimited" } as const;
    const down = { failure: "unavailable" } as const;
    const id = inReview(ada, "g1");
    // Two asks left: exactly the two Builds' files.
    db.prepare("UPDATE generations SET model_calls = ? WHERE id = ?").run(MAX_ASKS - 2, id);
    playtest.results.push(PLAY_PROBLEM);
    const model = new GatedModel([busy, busy, busy, busy, CODE_ANSWER, down, down, down, down, CODE_ANSWER]);
    const pipe = pipeline(model);
    pipe.approve(ada, id);
    await waitOut(model, id, [1, 2, 3, 4, 6, 7, 8, 9]);
    await until(() => stateOf(id) === "ready" || stateOf(id) === "failed");
    expect(generation(id)).toMatchObject({ state: "ready", builds: 2, asks: MAX_ASKS, waiting: null });
    expect(stepsOf(db, id).filter((step) => step.kind !== "playtest").map((step) => step.outcome)).toEqual([...Array(4).fill("rateLimited"), "answered", ...Array(4).fill("unavailable"), "answered"]);
  });

  test(`a busy answer that came only after more than ${QUICK_FAILURE_MS / 1000} seconds isn't made again`, async () => {
    const ada = account("ada");
    const limits: number[] = [];
    const pipe = pipeline(failingAfter(QUICK_FAILURE_MS + 1, limits, "rateLimited"));
    const id = started(pipe.start(ada, "taps"));
    await until(() => stateOf(id) === "failed");
    expect(limits).toHaveLength(1);
    expect(generation(id)).toMatchObject({ reason: REASONS.unavailable, asks: 1 });
  });

  test("a restart in the middle of an ask repeats the ask, counted again: never fewer asks than were really begun, never more than the budget", async () => {
    const ada = account("ada");
    const busy = { failure: "rateLimited" } as const;
    const first = new GatedModel([busy, busy], () => CONCEPT_ANSWER);
    const before = pipeline(first);
    const id = started(before.start(ada, "taps"));
    await waitOut(first, id, [1]);
    await until(() => first.calls.length === 2 && generation(id).waiting !== null, "the second wait");
    first.held = true;
    clock.advance(UNAVAILABLE_WAITS_MS[1]);
    await until(() => first.waiting === 1, "the third call, held");
    // Three calls so far, all of one ask.
    expect(generation(id).asks).toBe(1);
    before.stop();
    await before.settled();
    expect(generation(id)).toMatchObject({ state: "concept", asks: 1 });

    const after = new GatedModel([busy, CONCEPT_ANSWER]);
    pipeline(after);
    await waitOut(after, id, [1]);
    await until(() => stateOf(id) === "review");
    expect(stepsOf(db, id).map((step) => step.outcome)).toEqual(["rateLimited", "rateLimited", "interrupted", "rateLimited", "valid"]);
    // The ask cut short, and the one made after the restart.
    expect(generation(id).asks).toBe(2);
  });

  test("a restart can't spend past the budget: a Generation cut short in its last ask is not asked again", async () => {
    const ada = account("ada");
    const id = inReview(ada, "g1");
    db.prepare("UPDATE generations SET model_calls = ? WHERE id = ?").run(MAX_ASKS - 1, id);
    const first = new GatedModel([], () => CODE_ANSWER);
    first.held = true;
    const before = pipeline(first);
    before.approve(ada, id);
    await until(() => first.waiting === 1, "the last ask, held");
    before.stop();
    await before.settled();
    expect(generation(id)).toMatchObject({ state: "build", asks: MAX_ASKS });

    const after = new GatedModel([], () => CODE_ANSWER);
    pipeline(after);
    await until(() => stateOf(id) === "failed");
    expect(after.calls).toHaveLength(0);
    expect(generation(id)).toMatchObject({ asks: 16, reason: "The AI has been asked as many times as it may be, and the Game still hadn't passed its Playtest." });
  });

  test("a Concept still being drafted when the asks run out fails, saying so in the Creator's words", async () => {
    const ada = account("ada");
    const first = new GatedModel([], () => "no Concept here");
    first.held = true;
    const before = pipeline(first);
    const id = started(before.start(ada, "taps"));
    await until(() => first.waiting === 1, "the first ask, held");
    before.stop();
    await before.settled();
    db.prepare("UPDATE generations SET model_calls = ? WHERE id = ?").run(MAX_ASKS, id);

    const after = new GatedModel([], () => "no Concept here");
    pipeline(after);
    await until(() => stateOf(id) === "failed");
    expect(after.calls).toHaveLength(0);
    expect(generation(id).reason).toBe("The AI has been asked as many times as it may be, and the Concept still wasn't usable.");
  });

  test("a rejected key fails it at once, saying to check the key", async () => {
    const ada = account("ada");
    const model = new GatedModel([{ failure: "keyRejected" }]);
    const pipe = pipeline(model);
    const id = started(pipe.start(ada, "taps"));
    await until(() => stateOf(id) === "failed");
    expect(generation(id)).toMatchObject({ reason: REASONS.keyRejected });
    expect(model.calls).toHaveLength(1);
  });

  test("a key deleted while it waits fails it, saying to save it again; no key is ever logged or put in a reason", async () => {
    const ada = account("ada");
    const pipe = pipeline(new GatedModel([CODE_ANSWER]));
    const id = inReview(ada, "g1");
    db.prepare("DELETE FROM genai_keys WHERE account_id = ?").run(ada);
    pipe.approve(ada, id);
    await until(() => stateOf(id) === "failed");
    expect(generation(id)).toMatchObject({ reason: REASONS.noKey, asks: 0 });
    expect(JSON.stringify([logged, generation(id), stepsOf(db, id)])).not.toContain("sk-test");
  });
});

describe("the queue", () => {
  test("two worked on at once on the site; the rest wait, each told its place", async () => {
    const [ada, bo, cy, di] = ["ada", "bo", "cy", "di"].map(account);
    const model = new GatedModel([], () => CONCEPT_ANSWER);
    model.held = true;
    const pipe = pipeline(model);
    const ids = [ada, bo, cy, di].map((who) => started(pipe.start(who ?? "", "taps")));
    await until(() => model.waiting === 2);
    expect(ids.map((id) => pipe.place(id))).toEqual([0, 0, 1, 2]);
    model.release();
    await until(() => ids.every((id) => stateOf(id) === "review"));
  });

  test("one at a time for an account: while one is in the line or worked on, starting or approving another is refused", async () => {
    const ada = account("ada");
    const model = new GatedModel([], ANSWER);
    model.held = true;
    const pipe = pipeline(model);
    const review = inReview(ada, "earlier");
    const first = started(pipe.start(ada, "taps"));
    expect(pipe.start(ada, "more taps")).toMatchObject({ ok: false, status: 409 });
    expect(pipe.approve(ada, review)).toMatchObject({ ok: false, status: 409 });
    expect(stateOf(review)).toBe("review");
    model.release();
    await until(() => stateOf(first) === "review");
    // The first now waits on its Creator, so the other may go.
    expect(pipe.approve(ada, review)).toEqual({ ok: true });
    await until(() => stateOf(review) === "ready");
  });

  test(`${MAX_WAITING_GENERATIONS} may wait; the next is refused`, async () => {
    const model = new GatedModel([], () => CONCEPT_ANSWER);
    model.held = true;
    const pipe = pipeline(model);
    const accounts = Array.from({ length: MAX_WAITING_GENERATIONS + 3 }, (_, n) => account(`a${n}`));
    for (const who of accounts.slice(0, MAX_WAITING_GENERATIONS + 2)) started(pipe.start(who, "taps"));
    expect(pipe.start(accounts.at(-1) ?? "", "taps")).toEqual({ ok: false, status: 503, error: "The AI's line is full. Try again in a few minutes." });
    model.release();
  });

  test(`${GENERATIONS_PER_DAY} started a day, failed ones included (here, a rejected key); a day later, more`, async () => {
    const ada = account("ada");
    const pipe = pipeline(new GatedModel([], () => ({ failure: "keyRejected" })));
    for (let n = 0; n < GENERATIONS_PER_DAY; n += 1) {
      const id = started(pipe.start(ada, `idea ${n}`));
      await until(() => stateOf(id) === "failed");
    }
    expect(pipe.start(ada, "one more")).toMatchObject({ ok: false, status: 429 });
    clock.advance(24 * 60 * 60 * 1000 + 1000);
    expect(pipe.start(ada, "one more").ok).toBe(true);
  });

  test("no key saved, an empty idea, or the most Games already: refused before anything is made", () => {
    const ada = account("ada");
    createAccount(db, { id: "nokey", email: "nokey@purdue.edu", createdAt: 1 });
    const pipe = pipeline(new GatedModel());
    expect(pipe.start("nokey", "taps")).toMatchObject({ ok: false, status: 409 });
    expect(pipe.start(ada, "   ")).toMatchObject({ ok: false, status: 400 });
    for (let n = 0; n < GAMES_PER_ACCOUNT; n += 1) db.prepare("INSERT INTO games (id, owner_id, created_at) VALUES (?, ?, 1)").run(`game-${n}`, ada);
    expect(pipe.start(ada, "taps")).toEqual({ ok: false, status: 409, error: REASONS.tooManyGames });
    expect(db.prepare("SELECT count(*) AS n FROM generations").get()?.["n"]).toBe(0);
  });

  test("the Generations' Playtests take one slot at a time, so an Upload waits behind one at most", async () => {
    const [ada, bo] = ["ada", "bo"].map(account);
    playtest.held = true;
    const pipe = pipeline(new GatedModel([], () => CODE_ANSWER));
    const ids = [inReview(ada ?? "", "g1"), inReview(bo ?? "", "g2")];
    for (const [n, id] of ids.entries()) pipe.approve([ada, bo][n] ?? "", id);
    await until(() => ids.every((id) => stateOf(id) === "playtest"));
    await new Promise((go) => setTimeout(go, 20));
    expect(playtest.running).toBe(1);
    playtest.release();
    await until(() => playtest.runs.length === 2);
    playtest.release();
    await until(() => ids.every((id) => stateOf(id) === "ready"));
    expect(playtest.most).toBe(1);
  });
});

describe("cancelling", () => {
  test("while the AI drafts the Concept: the call is given up at once, and its place freed", async () => {
    const [ada, bo] = ["ada", "bo"].map(account);
    const model = new GatedModel([], () => CONCEPT_ANSWER);
    model.held = true;
    const pipe = pipeline(model);
    const id = started(pipe.start(ada ?? "", "taps"));
    await until(() => model.waiting === 1);
    expect(pipe.cancel(ada ?? "", id)).toBe(true);
    await pipe.settled();
    expect(generation(id)).toMatchObject({ state: "cancelled", reason: REASONS.cancelled });
    expect(pipe.cancel(ada ?? "", id)).toBe(false);
    expect(pipe.cancel(bo ?? "", id)).toBe(false);
  });

  test("while waiting in line, in review, in its Build and in its Playtest: cancelled, and nothing made", async () => {
    const [ada, bo, cy, di] = ["ada", "bo", "cy", "di"].map((who) => account(who) ?? "");
    const model = new GatedModel([], () => CODE_ANSWER);
    model.held = true;
    playtest.held = true;
    const pipe = pipeline(model);
    const inBuild = inReview(ada ?? "", "build");
    pipe.approve(ada ?? "", inBuild);
    const inLine = started(pipe.start(bo ?? "", "taps"));
    const inPlaytest = inReview(cy ?? "", "playtest");
    const waiting = inReview(di ?? "", "review");
    await until(() => model.waiting === 2);
    expect(pipe.place(inLine)).toBe(0);
    // Into its Playtest: the third's call answers once the first two are cancelled.
    expect(pipe.cancel(ada ?? "", inBuild)).toBe(true);
    pipe.approve(cy ?? "", inPlaytest);
    expect(pipe.place(inPlaytest)).toBe(1);
    expect(pipe.cancel(bo ?? "", inLine)).toBe(true);
    model.release();
    await until(() => stateOf(inPlaytest) === "playtest" && playtest.running === 1);
    expect(pipe.cancel(cy ?? "", inPlaytest)).toBe(true);
    playtest.release();
    expect(pipe.cancel(di ?? "", waiting)).toBe(true);
    await pipe.settled();
    expect([inBuild, inLine, inPlaytest, waiting].map(stateOf)).toEqual(["cancelled", "cancelled", "cancelled", "cancelled"]);
    expect(db.prepare("SELECT count(*) AS n FROM games").get()?.["n"]).toBe(0);
  });

});

describe("a restart carries each Generation on from the start of its stage", () => {
  test("in concept: drafted again by the next start; the cut-short step written as interrupted", async () => {
    const ada = account("ada");
    const first = new GatedModel([], () => CONCEPT_ANSWER);
    first.held = true;
    const before = pipeline(first);
    const id = started(before.start(ada, "taps"));
    await until(() => first.waiting === 1);
    // As a restart: the old pipeline's work ends where it is, mid-call.
    before.stop();
    await before.settled();
    expect(stateOf(id)).toBe("concept");
    pipeline(new GatedModel([CONCEPT_ANSWER]));
    await until(() => stateOf(id) === "review");
    expect(stepsOf(db, id).map((step) => step.outcome)).toEqual(["interrupted", "valid"]);
    expect(generation(id).asks).toBe(2);
  });

  test("in review: it just waits", async () => {
    const ada = account("ada");
    const id = inReview(ada, "waiting");
    const model = new GatedModel();
    const after = pipeline(model);
    await new Promise((go) => setTimeout(go, 20));
    expect([stateOf(id), after.place(id), model.calls.length]).toEqual(["review", undefined, 0]);
  });

  test("in build: asks again, with the last file and the problems its check found", async () => {
    const ada = account("ada");
    const id = inReview(ada, "g1");
    playtest.results.push({ ok: false, problems: [{ stage: "types", message: "Type 'string' is not assignable to type 'number'.", line: 3 }] });
    const first = new GatedModel([CODE_ANSWER]);
    const before = pipeline(first);
    before.approve(ada, id);
    // Back in build after its type error: stopped there, before (or during) its next call.
    await until(() => generation(id).typeFixes === 1 && stateOf(id) === "build");
    before.stop();
    await before.settled();
    const next = new GatedModel([CODE_ANSWER]);
    pipeline(next);
    await until(() => stateOf(id) === "ready");
    expect(next.calls[0]?.messages[1]?.content).toContain("- types, line 3: Type 'string' is not assignable to type 'number'.");
    expect(next.calls[0]?.messages[1]?.content).toContain("// the Game");
  });

  test("in playtest: checks the file again, without asking the model", async () => {
    const ada = account("ada");
    const id = inReview(ada, "g1");
    playtest.held = true;
    const before = pipeline(new GatedModel([CODE_ANSWER]));
    before.approve(ada, id);
    await until(() => stateOf(id) === "playtest" && playtest.running === 1);
    before.stop();
    const next = new GatedModel();
    const fresh = new FakePlaytest();
    pipeline(next, fresh);
    await until(() => stateOf(id) === "ready");
    expect(next.calls).toHaveLength(0);
    expect(fresh.runs.map((run) => run.source)).toEqual(["// the Game\n"]);
    // The stopped pipeline's Playtest ends too, late: it makes nothing.
    playtest.release();
    await before.settled();
    expect(countGames(db, ada)).toBe(1);
    expect(db.prepare("SELECT count(*) AS n FROM versions").get()?.["n"]).toBe(1);
  });

  test("in build, after an answer with no code: what the last file's check found goes back too", async () => {
    const ada = account("ada");
    const id = inReview(ada, "g1");
    moveGeneration(db, id, ["review"], "build", { code: "// the last file", builds: 1, typeFixes: 2 }, 1);
    endStep(db, id, beginStep(db, id, "playtest", 1), "problems", [{ stage: "types", message: "Cannot find name 'tap'.", line: 7 }], 1);
    endStep(db, id, beginStep(db, id, "typeFix", 1), "noCode", [{ stage: "source", message: "The answer has no code block." }], 1);
    const next = new GatedModel([CODE_ANSWER]);
    pipeline(next);
    await until(() => stateOf(id) === "ready");
    const asked = next.calls[0]?.messages[1]?.content ?? "";
    expect(asked).toContain("// the last file");
    expect(asked).toContain("- types, line 7: Cannot find name 'tap'.\n- source: The answer has no code block.");
  });

  test("in build, after an answer cut off for length: what the last file's check found goes back too", async () => {
    const ada = account("ada");
    const id = inReview(ada, "g1");
    moveGeneration(db, id, ["review"], "build", { code: "// the last file", builds: 1, typeFixes: 2 }, 1);
    endStep(db, id, beginStep(db, id, "playtest", 1), "problems", [{ stage: "types", message: "Cannot find name 'tap'.", line: 1 }], 1);
    endStep(db, id, beginStep(db, id, "typeFix", 1), "cutOff", [{ stage: "source", message: "The answer was cut off." }], 1);
    const next = new GatedModel([CODE_ANSWER]);
    pipeline(next);
    await until(() => stateOf(id) === "ready");
    const asked = next.calls[0]?.messages[1]?.content ?? "";
    expect(asked).toContain("- types, line 1 (`// the last file`): Cannot find name 'tap'.\n- source: The answer was cut off.");
  });

  test("a Build carried on after its Creator reached the most Games ends before spending a call", async () => {
    const ada = account("ada");
    const id = inReview(ada, "g1");
    moveGeneration(db, id, ["review"], "build", { builds: 1, typeFixes: 0 }, 1);
    for (let n = 0; n < GAMES_PER_ACCOUNT; n += 1) db.prepare("INSERT INTO games (id, owner_id, created_at) VALUES (?, ?, 1)").run(`game-${n}`, ada);
    const next = new GatedModel([CODE_ANSWER]);
    pipeline(next);
    await until(() => stateOf(id) === "failed");
    expect(generation(id)).toMatchObject({ reason: REASONS.tooManyGames, asks: 0 });
    expect(next.calls).toHaveLength(0);
  });

  test("a row that makes no sense fails, saying why, and never stops the pipeline from starting", async () => {
    const ada = account("ada");
    createGeneration(db, { id: "broken", accountId: ada, kind: "generation", idea: "x", state: "concept", at: 1 });
    db.prepare("UPDATE generations SET state = 'build', concept = '{\"not\": \"a Concept\"}', builds = 1 WHERE id = 'broken'").run();
    const model = new GatedModel();
    expect(() => pipeline(model)).not.toThrow();
    await until(() => stateOf("broken") === "failed");
    expect(generation("broken").reason).toBe(REASONS.conceptUnreadable);
    expect(model.calls).toHaveLength(0);
  });

  test("a Build whose steps can't be read fails as the site's own error, and the pipeline still starts and works", async () => {
    const [ada, bo] = ["ada", "bo"].map((who) => account(who));
    const broken = inReview(ada ?? "", "unreadable");
    moveGeneration(db, broken, ["review"], "build", { builds: 1, typeFixes: 0 }, 1);
    endStep(db, broken, beginStep(db, broken, "playtest", 1), "problems", [], 1);
    db.prepare("UPDATE generation_steps SET problems = '{\"not\": \"a list\"}' WHERE generation_id = ?").run(broken);
    const model = new GatedModel([CONCEPT_ANSWER]);
    const pipe = pipeline(model);
    await until(() => stateOf(broken) === "failed");
    expect(generation(broken).reason).toBe(REASONS.site);
    const id = started(pipe.start(bo ?? "", "taps"));
    await until(() => stateOf(id) === "review");
    // Its Creator isn't held up by it: they can start another.
    expect(pipe.start(ada ?? "", "taps").ok).toBe(true);
  });
});

describe("one budget: 16 asks, and every start counts", () => {
  const TYPE_PROBLEM: RunResult = { ok: false, problems: [{ stage: "types", message: "Type 'string' is not assignable to type 'number'." }] };
  const DONE = ["review", "ready", "failed", "cancelled"];

  /** Moves the clock past every wait for GenAI Studio, until the Generation leaves the pipeline's hands. */
  async function throughWaits(id: string): Promise<void> {
    for (let i = 0; i < 20_000 && !DONE.includes(stateOf(id)); i += 1) {
      const until = generation(id).waiting?.until;
      if (until !== undefined) clock.advance(Math.max(0, until * 1000 - clock.now()));
      await new Promise((go) => setTimeout(go, 0));
    }
    if (!DONE.includes(stateOf(id))) throw new Error(`the Generation is still in ${stateOf(id)}`);
  }

  test("a Generation never makes more than 16 asks: one for its Concept and 15 in its Builds, each tried again 4 times while GenAI Studio is busy, and the 17th is never made", async () => {
    const ada = account("ada");
    // GenAI Studio turns away 4 calls of every 5 as busy, at once: each ask gets its answer on its 5th call.
    let calls = 0;
    const model = new GatedModel([], (messages) => ((calls += 1) % 5 === 0 ? ANSWER(messages) : { failure: "rateLimited" }));
    // Each Build: its file and 4 type fixes, the last of which fails in play. 5 asks a Build.
    for (let build = 0; build < 4; build += 1) playtest.results.push(TYPE_PROBLEM, TYPE_PROBLEM, TYPE_PROBLEM, TYPE_PROBLEM, PLAY_PROBLEM);
    const pipe = pipeline(model);
    const id = started(pipe.start(ada, "taps"));
    await throughWaits(id);
    expect(stateOf(id)).toBe("review");
    pipe.approve(ada, id);
    await throughWaits(id);
    expect(generation(id)).toMatchObject({ state: "failed", reason: "The AI has been asked as many times as it may be, and the Game still hadn't passed its Playtest.", waiting: null });
    expect(generation(id).asks).toBe(16);
    // 16 asks of 5 calls each: the busy answers neither used up asks nor bought more.
    expect(model.calls).toHaveLength(80);
    expect(stepsOf(db, id).filter((step) => step.kind !== "playtest")).toHaveLength(80);
    expect(countGames(db, ada)).toBe(0);
  });

  test("a Creator whose key GenAI Studio throttles starts 8 Generations in a day and no more: each one that fails as unavailable counts", async () => {
    const ada = account("ada");
    const model = new GatedModel([], () => ({ failure: "rateLimited" }));
    const pipe = pipeline(model);
    for (let n = 0; n < 8; n += 1) {
      const id = started(pipe.start(ada, `idea ${n}`));
      await throughWaits(id);
      expect(generation(id)).toMatchObject({ state: "failed", reason: REASONS.unavailable });
      expect(generation(id).asks).toBe(1);
    }
    const before = model.calls.length;
    expect(pipe.start(ada, "one more")).toEqual({ ok: false, status: 429, error: "You can start 8 Generations a day. Try again tomorrow." });
    await pipe.settled();
    expect(model.calls).toHaveLength(before);
    expect(REASONS.unavailable).not.toContain("doesn't count");
  });

  test("the site's own error counts toward the day too", async () => {
    const ada = account("ada");
    const broken = pipeline(
      new GatedModel([], () => {
        throw new Error("a bug of the site's");
      }),
    );
    for (let n = 0; n < 8; n += 1) {
      const id = started(broken.start(ada, `idea ${n}`));
      await until(() => stateOf(id) === "failed");
      expect(generation(id).reason).toBe(REASONS.site);
    }
    expect(broken.start(ada, "one more")).toMatchObject({ ok: false, status: 429 });
  });

  test("a Concept waits for its Creator as long as it takes: after 60 days it is still in review, and can be approved", async () => {
    const ada = account("ada");
    const id = inReview(ada, "old");
    const pipe = pipeline(new GatedModel([], () => CODE_ANSWER));
    for (let day = 0; day < 60; day += 1) clock.advance(24 * 60 * 60 * 1000);
    expect(generation(id)).toMatchObject({ state: "review", reason: null });
    expect(pipe.approve(ada, id)).toEqual({ ok: true });
    await until(() => stateOf(id) === "ready");
  });
});
