/**
 * Mash-Up Monsters: a drawing game for 4 to 12.
 *
 * There is one creature for every Player, each drawn in three parts by three different Players who
 * never see each other's: first everyone draws a head, then a body, then legs, each for a different
 * creature. Then the creatures go up on the Screen one at a time, whole, with a name, and everyone
 * who didn't draw part of it rates it on their phone. Every rating is points for its three artists.
 * At the end the best-rated creature is shown once more.
 *
 * Late joiners wait for the next Match: every creature's artists are settled at the start.
 */
import {
  defineGame,
  type ButtonPart,
  type Context,
  type Drawing,
  type PicturePart,
  type Player,
  type Shape,
  type Step,
  type Stroke,
} from "@boilergames/sdk/v1";

export const DRAW_MS = 60_000;
/** How long a creature is on show while it is rated, and how long once everyone has rated it. */
export const SHOW_MS = 15_000;
export const SETTLE_MS = 4_000;
export const BEST_MS = 12_000;
/**
 * The most points a part is kept with. A pad allows 2,000; 36 parts that big (12 Players) come
 * close to the most state a Match may keep, so a bigger part is thinned as it is stored.
 */
export const KEPT_POINTS = 800;

/** The three parts of a creature, top to bottom, with what each artist is told. */
export const PARTS: readonly { readonly name: string; readonly told: string }[] = [
  { name: "head", told: "Draw a HEAD. Fill the square, and end the neck at the bottom middle." },
  { name: "body", told: "Draw a BODY. The neck joins at the top middle; the legs join at the bottom." },
  { name: "legs", told: "Draw LEGS: or tentacles, wheels, a tail, anything. They join the body at the top." },
];

/** What a rating is worth. */
export const RATINGS: readonly { readonly label: string; readonly points: number }[] = [
  { label: "Meh", points: 0 },
  { label: "Good", points: 1 },
  { label: "Masterpiece", points: 2 },
];

const ADJECTIVES = ["Wobbly", "Grumpy", "Sparkly", "Soggy", "Mighty", "Sneaky", "Fluffy", "Spicy", "Sleepy", "Bouncy", "Crispy", "Majestic", "Nervous", "Fancy"];
const NOUNS = ["Gloopasaurus", "Snorkelbeast", "Mumblewump", "Toastwing", "Noodlehorn", "Grumblefoot", "Wigglebot", "Puddlesnout", "Fizzlejaw", "Bogglesprout", "Crumbletoe", "Zoomslug", "Blobfinch", "Pricklepuff"];

type Phase = "draw" | "show" | "best";

export interface State {
  readonly phase: Phase;
  /** While drawing: which part everyone is drawing, as a place in PARTS. */
  readonly part: number;
  /** Everyone who started, in a shuffled order. Creature `c`'s part `k` is drawn by artists[(c + k) % count]. */
  readonly artists: readonly string[];
  /** Each creature's name, by creature number. */
  readonly names: readonly string[];
  /** The parts drawn so far, keyed "creature-part". */
  readonly drawings: Readonly<Record<string, Drawing>>;
  /** The creatures with at least one part drawn, in the order they are shown. */
  readonly lineup: readonly number[];
  /** While showing: which creature in `lineup` is on show. */
  readonly showing: number;
  /** The ratings of the creature on show: rater id to points given. */
  readonly ratings: Readonly<Record<string, number>>;
  /** Whether everyone who can rate the creature on show has. */
  readonly settled: boolean;
  /** The points each creature got, by creature number. */
  readonly points: Readonly<Record<string, number>>;
  readonly scores: Readonly<Record<string, number>>;
}

export type Action = { readonly type: "draw"; readonly drawing: Drawing } | { readonly type: "rate"; readonly points: number };

/** Who draws part `part` of creature `creature`. */
export function artistOf(state: State, creature: number, part: number): string {
  return state.artists[(creature + part) % state.artists.length] ?? "";
}

/** The creature `player` draws part `part` of. */
export function creatureFor(state: State, player: string, part: number): number {
  const n = state.artists.length;
  return (((state.artists.indexOf(player) - part) % n) + n) % n;
}

const key = (creature: number, part: number) => `${creature}-${part}`;

/** The three artists of a creature, head first. */
function artistsOf(state: State, creature: number): string[] {
  return PARTS.map((_, part) => artistOf(state, creature, part));
}

/** Who may rate the creature on show: everyone still here who drew none of it. */
function raters(state: State, players: readonly Player[]): string[] {
  const creature = state.lineup[state.showing];
  if (creature === undefined) return [];
  const drew = artistsOf(state, creature);
  return players.filter((p) => !drew.includes(p.id)).map((p) => p.id);
}

/** Shows the creature at `showing` in the lineup, or the best one once all have been shown. */
function show(state: State, showing: number): Step<State> {
  if (showing < state.lineup.length) return { state: { ...state, phase: "show", showing, ratings: {}, settled: false }, timer: SHOW_MS };
  return { state: { ...state, phase: "best" }, timer: BEST_MS };
}

/** Moves on once nobody still here is being waited for. */
function advance(state: State, ctx: Context): Step<State> {
  if (state.phase === "draw") {
    const waiting = ctx.players.filter((p) => !(key(creatureFor(state, p.id, state.part), state.part) in state.drawings));
    if (waiting.length > 0) return { state };
    return nextPart(state);
  }
  if (state.phase === "show" && !state.settled && raters(state, ctx.players).every((id) => id in state.ratings)) {
    return { state: { ...state, settled: true }, timer: SETTLE_MS };
  }
  return { state };
}

/** On to the next part, or, after the legs, to the show. */
function nextPart(state: State): Step<State> {
  if (state.part + 1 < PARTS.length) return { state: { ...state, part: state.part + 1 }, timer: DRAW_MS };
  const lineup = state.artists.map((_, c) => c).filter((c) => PARTS.some((_, k) => key(c, k) in state.drawings));
  return show({ ...state, lineup }, 0);
}

/** Adds up the creature on show's ratings, for it and for its artists. */
function score(state: State): State {
  const creature = state.lineup[state.showing];
  if (creature === undefined) return state;
  const got = Object.values(state.ratings).reduce((a, b) => a + b, 0);
  const scores = { ...state.scores };
  for (const id of artistsOf(state, creature)) scores[id] = (scores[id] ?? 0) + got;
  return { ...state, points: { ...state.points, [String(creature)]: got }, scores };
}

/** Scores for the Players still here, 0 for anyone who never scored. */
function present(scores: Readonly<Record<string, number>>, players: readonly Player[]): Record<string, number> {
  return Object.fromEntries(players.map((p) => [p.id, scores[p.id] ?? 0]));
}

/** The best-rated creature: the first shown, among those tied. */
function best(state: State): number | undefined {
  let top: number | undefined;
  for (const c of state.lineup) if (top === undefined || (state.points[String(c)] ?? 0) > (state.points[String(top)] ?? 0)) top = c;
  return top;
}

export default defineGame<State, Action>({
  about: {
    title: "Mash-Up Monsters",
    players: { min: 4, max: 12 },
    look: { colors: { background: "#d8f3dc", surface: "#ffffff", text: "#1b2f2a", accent: "#7b2cbf" }, font: "handwritten", corners: "round" },
  },

  start(ctx) {
    const artists = ctx.rng.shuffle(ctx.players.map((p) => p.id));
    const adjectives = ctx.rng.shuffle(ADJECTIVES);
    const nouns = ctx.rng.shuffle(NOUNS);
    const names = artists.map((_, i) => `The ${adjectives[i % adjectives.length]} ${nouns[i % nouns.length]}`);
    return {
      state: { phase: "draw", part: 0, artists, names, drawings: {}, lineup: [], showing: 0, ratings: {}, settled: false, points: {}, scores: {} },
      timer: DRAW_MS,
    };
  },

  onAction(state, player, action, ctx) {
    switch (action.type) {
      case "draw": {
        if (state.phase !== "draw" || !state.artists.includes(player.id)) return { state };
        const at = key(creatureFor(state, player.id, state.part), state.part);
        if (at in state.drawings) return { state };
        return advance({ ...state, drawings: { ...state.drawings, [at]: thin(action.drawing, KEPT_POINTS) } }, ctx);
      }
      case "rate":
        if (state.phase !== "show" || state.settled || player.id in state.ratings || !raters(state, ctx.players).includes(player.id)) return { state };
        if (!RATINGS.some((r) => r.points === action.points)) return { state };
        return advance({ ...state, ratings: { ...state.ratings, [player.id]: action.points } }, ctx);
    }
  },

  onTimer(state, ctx) {
    switch (state.phase) {
      case "draw":
        // Whoever didn't finish in time leaves that part blank.
        return nextPart(state);
      case "show":
        return show(score(state), state.showing + 1);
      case "best":
        return { state, end: { scores: present(state.scores, ctx.players) } };
    }
  },

  // Someone who leaves is no longer waited for. Parts they drew stay in their creatures; parts they
  // didn't get to are left blank.
  onLeave: (state, _player, ctx) => advance(state, ctx),

  screen(state, players) {
    const name = (id: string) => players.find((p) => p.id === id)?.name ?? "someone who left";
    switch (state.phase) {
      case "draw": {
        const part = PARTS[state.part]!;
        return {
          parts: [
            { kind: "text", tone: "quiet", text: `Part ${state.part + 1} of ${PARTS.length}` },
            { kind: "text", size: "huge", text: `Everyone draw ${part.name === "legs" ? "some legs" : `a ${part.name}`}` },
            { kind: "text", size: "big", tone: "accent", text: "No peeking: each part goes on a different creature" },
            { kind: "timer" },
            {
              kind: "playerList",
              players: players
                .filter((p) => state.artists.includes(p.id))
                .map((p) => ({ id: p.id, mark: key(creatureFor(state, p.id, state.part), state.part) in state.drawings ? ("done" as const) : ("waiting" as const) })),
            },
          ],
        };
      }
      case "show": {
        const creature = state.lineup[state.showing] ?? 0;
        const credits = PARTS.map((p, k) => `${p.name} by ${name(artistOf(state, creature, k))}`).join(", ");
        const rated = Object.keys(state.ratings).length;
        const total = Object.values(state.ratings).reduce((a, b) => a + b, 0);
        return {
          parts: [
            { kind: "text", tone: "quiet", text: `Creature ${state.showing + 1} of ${state.lineup.length}` },
            { kind: "text", size: "huge", tone: "accent", text: state.names[creature] ?? "" },
            monster(state, creature),
            { kind: "text", text: credits.charAt(0).toUpperCase() + credits.slice(1) },
            state.settled
              ? { kind: "text", size: "big", tone: "good", text: `${total === 1 ? "1 point" : `${total} points`} for its artists` }
              : { kind: "text", size: "big", text: `Rate it on your phone (${rated} so far)` },
            ...(state.settled ? [] : [{ kind: "timer" as const }]),
          ],
        };
      }
      case "best": {
        const top = best(state);
        if (top === undefined) return { parts: [{ kind: "text", size: "huge", text: "No creatures were drawn" }] };
        return {
          parts: [
            { kind: "text", size: "big", tone: "quiet", text: "Best in show" },
            { kind: "text", size: "huge", tone: "accent", text: state.names[top] ?? "" },
            { kind: "row", parts: [monster(state, top), { kind: "scoreboard", title: "Final scores", scores: present(state.scores, players) }] },
          ],
        };
      }
    }
  },

  controller(state, player) {
    switch (state.phase) {
      case "draw": {
        if (!state.artists.includes(player.id)) return { parts: [{ kind: "text", size: "big", text: "You're in the next Match" }] };
        const part = PARTS[state.part]!;
        const done = key(creatureFor(state, player.id, state.part), state.part) in state.drawings;
        if (done) return { parts: [{ kind: "timer" }, { kind: "text", size: "big", text: `Your ${part.name} is in. Waiting for the others.` }] };
        return { parts: [{ kind: "timer" }, { kind: "text", size: "big", tone: "accent", text: part.told }, { kind: "drawingPad", action: { type: "draw" } }] };
      }
      case "show": {
        const creature = state.lineup[state.showing] ?? 0;
        const mine = PARTS.findIndex((_, k) => artistOf(state, creature, k) === player.id);
        // Every phone counts down the creature's time on show with the Screen.
        const timer = { kind: "timer" as const };
        if (mine !== -1) return { parts: [timer, { kind: "text", size: "big", tone: "accent", text: `You drew its ${PARTS[mine]!.name}!` }, { kind: "text", tone: "quiet", text: "The others are rating it." }] };
        if (player.id in state.ratings || state.settled) return { parts: [timer, { kind: "text", size: "big", text: "Rated. Look at the Screen." }] };
        return {
          parts: [
            timer,
            { kind: "text", size: "big", text: `Rate ${state.names[creature] ?? "it"}` },
            ...RATINGS.map((r): ButtonPart<Action> => ({ kind: "button", label: r.points === 0 ? r.label : `${r.label} (+${r.points})`, action: { type: "rate", points: r.points } })),
          ],
        };
      }
      case "best":
        return { parts: [{ kind: "text", size: "big", text: `You scored ${state.scores[player.id] ?? 0}` }, { kind: "text", tone: "quiet", text: "Look at the Screen." }] };
    }
  },
});

/**
 * `drawing` with at most about `most` points: each stroke keeps its share, evenly spread, and always
 * its first and last point, so its shape barely changes. A drawing within the limit is kept as it is.
 */
export function thin(drawing: Drawing, most: number): Drawing {
  const total = drawing.strokes.reduce((sum, stroke) => sum + stroke.points.length / 2, 0);
  if (total <= most) return drawing;
  return {
    strokes: drawing.strokes.map((stroke) => {
      const count = stroke.points.length / 2;
      const keep = Math.max(Math.min(2, count), Math.round((count * most) / total));
      if (keep >= count) return stroke;
      const points: number[] = [];
      for (let i = 0; i < keep; i++) {
        const at = keep === 1 ? 0 : Math.round((i * (count - 1)) / (keep - 1));
        points.push(stroke.points[at * 2]!, stroke.points[at * 2 + 1]!);
      }
      return { ...stroke, points };
    }),
  };
}

// ---------------------------------------------------------------------------------------------
// The creature, put together

/** How far down each part starts: a little less than a pad's height, so the parts meet. */
const PART_STEP = 900;
/** Points per path: a path traced there and back stays well under the 2,000 characters a path may hold. */
const CHUNK = 80;

/**
 * One pen stroke as paths. A path is filled unless told otherwise, and an open line would fill
 * the shape it nearly closes, so each path goes along the stroke and back the same way: it encloses
 * nothing, and only its line shows. A stroke that is a single point is a dot.
 */
function strokeShapes(stroke: Stroke, dy: number): Shape<never>[] {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i + 1 < stroke.points.length; i += 2) {
    xs.push(Math.round(stroke.points[i]!));
    ys.push(Math.round(stroke.points[i + 1]!) + dy);
  }
  if (xs.length === 0) return [];
  if (xs.length === 1) return [{ shape: "circle", x: xs[0]!, y: ys[0]!, r: Math.max(1, stroke.width / 2), fill: stroke.color }];
  const shapes: Shape<never>[] = [];
  for (let start = 0; start < xs.length - 1; start += CHUNK - 1) {
    const end = Math.min(xs.length, start + CHUNK);
    const out: string[] = [];
    for (let i = start; i < end; i++) out.push(`${xs[i]},${ys[i]}`);
    // Every chunk has at least two points, so the way back is never empty.
    const back = out.slice(0, -1).reverse();
    shapes.push({ shape: "path", d: `M ${out.join(" L ")} L ${back.join(" L ")}`, stroke: stroke.color, strokeWidth: stroke.width, fill: "surface" });
  }
  return shapes;
}

/** A creature: its three parts one under the other, on the pads' white. A part never drawn is left blank. */
export function monster(state: State, creature: number): PicturePart<never> {
  const shapes: Shape<never>[] = [{ shape: "rect", x: 0, y: 0, width: 1000, height: PART_STEP * (PARTS.length - 1) + 1000, radius: 40, fill: "surface" }];
  PARTS.forEach((_, k) => {
    const drawing = state.drawings[key(creature, k)];
    for (const stroke of drawing?.strokes ?? []) shapes.push(...strokeShapes(stroke, k * PART_STEP));
  });
  return { kind: "picture", width: 1000, height: PART_STEP * (PARTS.length - 1) + 1000, shapes };
}
