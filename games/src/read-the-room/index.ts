/**
 * Read the Room: an opinion game for 3 to 16.
 *
 * Five rounds. Each round the Screen shows something to have an opinion on, with a scale from 0 to
 * 10 between two ends ("Pineapple on pizza": 0 is "a crime", 10 is "perfection"). On their phone
 * each Player taps their own answer, then their guess of the room's average. The reveal puts
 * everyone's answer on a number line on the Screen, with the average marked.
 *
 * Points: 3 for a guess within half a point of the average, 2 within one and a half, 1 within two
 * and a half; and 1 more for giving the room's most common answer.
 *
 * Late joiners are welcome: they join in at once, and are waited for like everyone else.
 */
import { defineGame, type Context, type PicturePart, type Player, type Shape, type Step } from "@boilergames/sdk/v1";

export const ROUNDS = 5;
export const ANSWER_MS = 45_000;
export const REVEAL_MS = 12_000;
export const SCALE_MAX = 10;
/** Points for a guess this close to the average, or closer: the first that fits counts. */
export const GUESS_POINTS: readonly { readonly within: number; readonly points: number }[] = [
  { within: 0.5, points: 3 },
  { within: 1.5, points: 2 },
  { within: 2.5, points: 1 },
];
/** The point for giving the room's most common answer. */
export const MAJORITY_POINTS = 1;

/** What to have an opinion on, and what 0 and 10 mean. */
export const QUESTIONS: readonly { readonly ask: string; readonly low: string; readonly high: string }[] = [
  { ask: "Pineapple on pizza", low: "A crime", high: "Perfection" },
  { ask: "A hot dog is a sandwich", low: "Never", high: "Obviously" },
  { ask: "How good are you at parallel parking?", low: "Hopeless", high: "Flawless" },
  { ask: "How spicy do you like your food?", low: "Mild", high: "Set me on fire" },
  { ask: "Early bird or night owl?", low: "Up at 6", high: "Up till 4" },
  { ask: "How messy is your room right now?", low: "Spotless", high: "A disaster" },
  { ask: "Your chances in a zombie apocalypse", low: "Gone on day one", high: "Last one standing" },
  { ask: "Cereal is a soup", low: "Never", high: "Obviously" },
  { ask: "How much do you love karaoke?", low: "Not a chance", high: "Hand me the mic" },
  { ask: "How fast do you text back?", low: "Days later", high: "Instantly" },
  { ask: "How competitive are you at board games?", low: "Here for fun", high: "Out for blood" },
  { ask: "How scary are clowns?", low: "Not at all", high: "Terrifying" },
  { ask: "A one-way trip to Mars", low: "Never", high: "Sign me up" },
  { ask: "How much do you trust your GPS?", low: "Not at all", high: "Blindly" },
  { ask: "Socks with sandals", low: "A fashion crime", high: "Peak style" },
  { ask: "How ready are you for finals?", low: "Doomed", high: "Totally ready" },
  { ask: "How long could you last without your phone?", low: "An hour", high: "A month" },
  { ask: "Is a pop-tart a ravioli?", low: "Absolutely not", high: "Absolutely" },
  { ask: "How good a singer are you?", low: "Please don't", high: "Born for the stage" },
  { ask: "How brave are you on roller coasters?", low: "Feet on the ground", high: "Front row" },
];

type Phase = "answer" | "reveal";

export interface State {
  readonly round: number;
  readonly phase: Phase;
  /** The questions in the order the rounds use them, as places in QUESTIONS. */
  readonly deck: readonly number[];
  /** This round's answers and guesses, from 0 to 10, by Player id. */
  readonly answers: Readonly<Record<string, number>>;
  readonly guesses: Readonly<Record<string, number>>;
  /** The average of this round's answers, for the reveal; null if nobody answered. */
  readonly average: number | null;
  /** What each Player scored in the round just shown, by Player id. */
  readonly earned: Readonly<Record<string, number>>;
  readonly scores: Readonly<Record<string, number>>;
}

export type Action = { readonly type: "answer"; readonly value: number } | { readonly type: "guess"; readonly value: number };

/** The question this round asks. */
export function question(state: State): (typeof QUESTIONS)[number] {
  return QUESTIONS[state.deck[state.round] ?? 0] ?? QUESTIONS[0]!;
}

function startRound(state: State, round: number): Step<State> {
  return { state: { ...state, round, phase: "answer", answers: {}, guesses: {}, average: null, earned: {} }, timer: ANSWER_MS };
}

/** The most common answers (all of them, if tied). */
export function mostCommon(answers: readonly number[]): number[] {
  const counts = new Map<number, number>();
  for (const a of answers) counts.set(a, (counts.get(a) ?? 0) + 1);
  const top = Math.max(0, ...counts.values());
  return [...counts.keys()].filter((a) => counts.get(a) === top);
}

/** Works out the average from the answers of the Players still here, scores the round and shows it. */
function reveal(state: State, players: readonly Player[]): Step<State> {
  const answered = players.filter((p) => p.id in state.answers);
  const values = answered.map((p) => state.answers[p.id] ?? 0);
  const average = values.length === 0 ? null : Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;
  const common = mostCommon(values);
  const earned: Record<string, number> = {};
  for (const p of players) {
    let points = 0;
    const guess = state.guesses[p.id];
    if (average !== null && guess !== undefined) points += GUESS_POINTS.find((g) => Math.abs(guess - average) <= g.within)?.points ?? 0;
    // With only one answer there is no "room" to agree with.
    const mine = state.answers[p.id];
    if (values.length > 1 && mine !== undefined && common.includes(mine)) points += MAJORITY_POINTS;
    earned[p.id] = points;
  }
  const scores = { ...state.scores };
  for (const [id, points] of Object.entries(earned)) scores[id] = (scores[id] ?? 0) + points;
  return { state: { ...state, phase: "reveal", average, earned, scores }, timer: REVEAL_MS };
}

/** Moves on once everyone still here has answered and guessed. */
function advance(state: State, ctx: Context): Step<State> {
  if (state.phase === "answer" && ctx.players.every((p) => p.id in state.answers && p.id in state.guesses)) return reveal(state, ctx.players);
  return { state };
}

/** Scores for the Players still here, 0 for anyone who never scored. */
function present(scores: Readonly<Record<string, number>>, players: readonly Player[]): Record<string, number> {
  return Object.fromEntries(players.map((p) => [p.id, scores[p.id] ?? 0]));
}

const isValue = (value: number) => Number.isInteger(value) && value >= 0 && value <= SCALE_MAX;

export default defineGame<State, Action>({
  about: {
    title: "Read the Room",
    players: { min: 3, max: 16 },
    look: { colors: { background: "#f7ede2", surface: "#ffffff", text: "#3d2c3e", accent: "#b23a48" }, font: "rounded", corners: "round" },
  },

  start: (ctx) =>
    startRound({ round: 0, phase: "answer", deck: ctx.rng.shuffle(QUESTIONS.map((_, i) => i)).slice(0, ROUNDS), answers: {}, guesses: {}, average: null, earned: {}, scores: {} }, 0),

  onAction(state, player, action, ctx) {
    if (state.phase !== "answer" || !isValue(action.value)) return { state };
    switch (action.type) {
      case "answer":
        if (player.id in state.answers) return { state };
        return advance({ ...state, answers: { ...state.answers, [player.id]: action.value } }, ctx);
      case "guess":
        if (!(player.id in state.answers) || player.id in state.guesses) return { state };
        return advance({ ...state, guesses: { ...state.guesses, [player.id]: action.value } }, ctx);
    }
  },

  onTimer(state, ctx) {
    switch (state.phase) {
      case "answer":
        return reveal(state, ctx.players);
      case "reveal":
        if (state.round + 1 >= ROUNDS) return { state, end: { scores: present(state.scores, ctx.players) } };
        return startRound(state, state.round + 1);
    }
  },

  // A newcomer joins in at once: `advance` already waits for everyone in ctx.players.
  onJoin: (state) => ({ state }),

  // Someone who leaves is no longer waited for, and their answer drops out of the average.
  onLeave: (state, _player, ctx) => advance(state, ctx),

  screen(state, players) {
    const q = question(state);
    const heading = { kind: "text" as const, tone: "quiet" as const, text: `Round ${state.round + 1} of ${ROUNDS}` };
    switch (state.phase) {
      case "answer":
        return {
          parts: [
            heading,
            { kind: "text", size: "huge", text: q.ask },
            { kind: "text", size: "big", tone: "accent", text: `0 is "${q.low}", 10 is "${q.high}"` },
            { kind: "text", text: "On your phone: your own answer, then your guess of the room's average." },
            { kind: "timer" },
            {
              kind: "playerList",
              players: players.map((p) => ({
                id: p.id,
                mark: p.id in state.guesses ? ("done" as const) : ("waiting" as const),
                ...(p.id in state.answers && !(p.id in state.guesses) ? { note: "guessing" } : {}),
              })),
            },
          ],
        };
      case "reveal": {
        const closest = closestGuessers(state, players);
        return {
          parts: [
            heading,
            { kind: "text", size: "big", text: q.ask },
            state.average === null
              ? { kind: "text", size: "huge", text: "Nobody answered" }
              : { kind: "text", size: "huge", tone: "accent", text: `The room says ${state.average}` },
            numberLine(state, players),
            // More than a few names would wrap onto a second line: then the Screen just says how many.
            ...(closest.length === 0
              ? []
              : [{ kind: "text" as const, size: "big" as const, tone: "good" as const, text: `Best read: ${closest.length > 4 ? `${closest.length} of you` : closest.join(", ")}` }]),
            { kind: "scoreboard", title: state.round + 1 >= ROUNDS ? "Final scores" : "Scores so far", scores: present(state.scores, players) },
          ],
        };
      }
    }
  },

  controller(state, player) {
    const q = question(state);
    const ends = { kind: "text" as const, tone: "quiet" as const, text: `0 is "${q.low}", 10 is "${q.high}"` };
    const timer = { kind: "timer" as const };
    switch (state.phase) {
      case "answer": {
        const mine = state.answers[player.id];
        if (mine === undefined) {
          return { parts: [timer, { kind: "text", size: "big", text: q.ask }, { kind: "text", tone: "accent", text: "What do you think?" }, ends, scale<Action>((value) => ({ type: "answer", value }))] };
        }
        const guess = state.guesses[player.id];
        if (guess === undefined) {
          return {
            parts: [
              timer,
              { kind: "text", text: `You said ${mine}.` },
              { kind: "text", size: "big", tone: "accent", text: "Now guess the room's average" },
              ends,
              scale<Action>((value) => ({ type: "guess", value })),
            ],
          };
        }
        return { parts: [timer, { kind: "text", size: "big", text: `You said ${mine}, and guessed the room says ${guess}.` }, { kind: "text", tone: "quiet", text: "Waiting for the others." }] };
      }
      case "reveal": {
        const points = state.earned[player.id] ?? 0;
        const guess = state.guesses[player.id];
        return {
          parts: [
            points > 0 ? { kind: "text", size: "big", tone: "good", text: `+${points} this round` } : { kind: "text", size: "big", text: "No points this round" },
            ...(guess === undefined || state.average === null ? [] : [{ kind: "text" as const, text: `You guessed ${guess}; the room said ${state.average}.` }]),
            { kind: "text", tone: "quiet", text: "Look at the Screen." },
          ],
        };
      }
    }
  },
});

/** The names of whoever guessed closest to the average. */
function closestGuessers(state: State, players: readonly Player[]): string[] {
  const average = state.average;
  if (average === null) return [];
  const guessed = players.filter((p) => p.id in state.guesses);
  const off = (p: Player) => Math.abs((state.guesses[p.id] ?? 0) - average);
  const best = Math.min(...guessed.map(off));
  return guessed.filter((p) => off(p) === best).map((p) => p.name);
}

/** How wide and tall one number of the phone's scale is, in the picture's units. */
const PHONE_STEP = 100;
const PHONE_ROW = 120;
/** The phone's scale in two rows, so each number is a big enough target on a narrow phone. */
const PHONE_ROWS: readonly (readonly number[])[] = [
  [0, 1, 2, 3, 4, 5],
  [6, 7, 8, 9, 10],
];

/**
 * The 0 to 10 scale on a phone: a number line in two rows, 0 to 5 and 6 to 10, with a dot for each
 * number, sending the Action `tap` makes for it. Each number's whole cell takes the tap, an unfilled
 * box around its dot, so a finger near the dot is enough; the dot and its number lie on it and let
 * the tap through, and the number names the box for a screen reader.
 */
function scale<A>(tap: (value: number) => A): PicturePart<A> {
  const columns = Math.max(...PHONE_ROWS.map((row) => row.length));
  const shapes: Shape<A>[] = [];
  PHONE_ROWS.forEach((row, r) => {
    const cy = PHONE_ROW * (r + 0.5);
    // A shorter row is centred under the one above.
    const left = (PHONE_STEP * (columns - row.length)) / 2;
    shapes.push({ shape: "line", x1: left + PHONE_STEP / 2, y1: cy, x2: left + PHONE_STEP * (row.length - 0.5), y2: cy, stroke: "text", strokeWidth: 6 });
    row.forEach((value, c) => {
      const x = left + PHONE_STEP * (c + 0.5);
      shapes.push(
        { shape: "rect", x: x - PHONE_STEP / 2, y: cy - PHONE_ROW / 2, width: PHONE_STEP, height: PHONE_ROW, fill: "none", action: tap(value) },
        { shape: "circle", x, y: cy, r: 46, fill: "accent" },
        { shape: "label", x, y: cy, text: String(value), size: 50, align: "middle", fill: "surface" },
      );
    });
  });
  return { kind: "picture", width: PHONE_STEP * columns, height: PHONE_ROW * PHONE_ROWS.length, shapes };
}

/** How wide one step of the Screen's number line is, and how tall one name tag. */
const STEP = 104;
const TAG = 44;
/** The most name tags stacked on one answer. When more agree, every answer is a bar with a count instead. */
const MOST_TAGS = 5;

/**
 * The reveal: a number line with each Player's name stacked over their answer, and the average
 * marked. When more than MOST_TAGS give one answer, the names would make the line too tall to read
 * at all: then each answer is a bar as tall as its share, with how many gave it.
 */
function numberLine(state: State, players: readonly Player[]): PicturePart<never> {
  const stacks: Player[][] = Array.from({ length: SCALE_MAX + 1 }, () => []);
  for (const p of players) {
    const answer = state.answers[p.id];
    if (answer !== undefined) stacks[answer]?.push(p);
  }
  const tallest = Math.max(1, ...stacks.map((s) => s.length));
  const bars = tallest > MOST_TAGS;
  const axis = 70 + Math.min(tallest, MOST_TAGS) * TAG;
  const at = (value: number) => 60 + value * STEP;
  const shapes: Shape<never>[] = [{ shape: "line", x1: at(0) - 30, y1: axis, x2: at(SCALE_MAX) + 30, y2: axis, stroke: "text", strokeWidth: 4 }];
  for (let value = 0; value <= SCALE_MAX; value++) {
    shapes.push({ shape: "line", x1: at(value), y1: axis - 10, x2: at(value), y2: axis + 10, stroke: "text", strokeWidth: 4 });
    shapes.push({ shape: "label", x: at(value), y: axis + 46, text: String(value), size: 32, align: "middle", fill: "text" });
    const count = stacks[value]?.length ?? 0;
    if (bars) {
      if (count === 0) continue;
      const height = Math.round((count / tallest) * MOST_TAGS * TAG);
      shapes.push({ shape: "rect", x: at(value) - 40, y: axis - 14 - height, width: 80, height, radius: 8, fill: "surface", stroke: "text", strokeWidth: 2 });
      shapes.push({ shape: "label", x: at(value), y: axis - 34 - height + (height > 50 ? 44 : 0), text: String(count), size: 30, align: "middle", fill: "text" });
      continue;
    }
    stacks[value]?.forEach((p, i) => {
      const y = axis - 20 - (i + 1) * TAG;
      shapes.push({ shape: "rect", x: at(value) - 50, y, width: 100, height: TAG - 6, radius: 10, fill: "surface", stroke: "text", strokeWidth: 2 });
      shapes.push({ shape: "label", x: at(value), y: y + 28, text: p.name.length > 8 ? `${p.name.slice(0, 7)}…` : p.name, size: 24, align: "middle", fill: "text" });
    });
  }
  if (state.average !== null) {
    const x = Math.round(at(state.average));
    // Behind the axis and the name tags, which are listed after it, so no name is crossed out.
    shapes.unshift(
      { shape: "line", x1: x, y1: 30, x2: x, y2: axis + 14, stroke: "accent", strokeWidth: 6 },
      { shape: "label", x, y: 24, text: `average ${state.average}`, size: 26, align: "middle", fill: "accent" },
    );
  }
  return { kind: "picture", width: at(SCALE_MAX) + 60, height: axis + 64, shapes };
}
