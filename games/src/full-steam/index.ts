/**
 * Full Steam: a push-your-luck game for 3 to 16.
 *
 * Six rounds. In each, a boiler's pressure climbs on the Screen, a little every couple of seconds,
 * and it bursts at a point nobody can see. Everyone is in at the start of a round. Venting banks the
 * pressure at that moment as points and takes you out of the round; anyone still in when the boiler
 * bursts gets nothing for it. Whoever vents highest in a round gets a bonus on top.
 *
 * Each round one Player is the Engineer, and everyone knows who. Only the Engineer's phone shows a
 * range the burst point lies in. They may tell the room the truth, or not.
 *
 * Late joiners are welcome: they join in at the start of the next round (or at once, if the round
 * hasn't started rising yet) and take their turn as Engineer after everyone before them.
 */
import { defineGame, type Context, type Player, type Shape, type Step } from "@boilergames/sdk/v1";

export const ROUNDS = 6;
/** How long the Screen says whose round it is before the pressure starts to rise. */
export const BRIEFING_MS = 6_000;
/** How often the pressure rises. */
export const TICK_MS = 2_000;
/** How long a round's result stays up. */
export const RESULT_MS = 8_000;
/** The lowest and highest pressure a boiler can burst at. */
export const BURST_MIN = 25;
export const BURST_MAX = 100;
/** How much the pressure rises each tick, at least and at most. */
export const RISE_MIN = 3;
export const RISE_MAX = 8;
/** How wide the Engineer's range is. */
export const HINT_WIDTH = 20;
/** The bonus for venting highest in a round. */
export const LAST_OUT_BONUS = 10;

type Phase = "briefing" | "rising" | "result";

export interface State {
  readonly round: number;
  readonly phase: Phase;
  /** The pressure now. Always below `burst` until the boiler bursts. */
  readonly pressure: number;
  /** Where this round's boiler bursts. Secret: only the result shows it. */
  readonly burst: number;
  /** The range the Engineer is shown. `burst` lies in it. */
  readonly hint: { readonly low: number; readonly high: number };
  /** This round's Engineer, by Player id; null if they left. */
  readonly engineer: string | null;
  /** Who is taking part in this round: everyone here when it started, and joiners before it rose. */
  readonly playing: readonly string[];
  /** The pressure each Player vented at this round, by Player id. */
  readonly vented: Readonly<Record<string, number>>;
  /** Set in the result: whether the boiler burst before everyone got out. */
  readonly blew: boolean;
  /** What each Player scored in the round just shown, by Player id. */
  readonly earned: Readonly<Record<string, number>>;
  /** Points from every round so far, by Player id. */
  readonly scores: Readonly<Record<string, number>>;
  /** Who is Engineer when: those who started, shuffled, then joiners in the order they came. */
  readonly order: readonly string[];
}

export type Action = { readonly type: "vent" };

/** Those taking part this round who are still here and haven't vented: the ones at risk. */
export function stillIn(state: State, players: readonly Player[]): string[] {
  return state.playing.filter((id) => !(id in state.vented) && players.some((p) => p.id === id));
}

/** The next Engineer: who comes `round` places into the order, skipping anyone who has left. */
function engineerFor(order: readonly string[], round: number, players: readonly Player[]): string | null {
  const here = order.filter((id) => players.some((p) => p.id === id));
  return here.length === 0 ? null : (here[round % here.length] ?? null);
}

function startRound(state: State, round: number, ctx: Context): Step<State> {
  const burst = ctx.rng.int(BURST_MIN, BURST_MAX);
  // The burst point lies anywhere in the range, so where it sits in it gives nothing away.
  const low = burst - ctx.rng.int(0, HINT_WIDTH);
  return {
    state: {
      ...state,
      round,
      phase: "briefing",
      pressure: 0,
      burst,
      hint: { low, high: low + HINT_WIDTH },
      engineer: engineerFor(state.order, round, ctx.players),
      playing: ctx.players.map((p) => p.id),
      vented: {},
      blew: false,
      earned: {},
    },
    timer: BRIEFING_MS,
  };
}

/** Ends the round: points for everyone who vented, the bonus for the highest, nothing for the rest. */
function endRound(state: State, blew: boolean): Step<State> {
  const earned: Record<string, number> = {};
  for (const id of state.playing) earned[id] = state.vented[id] ?? 0;
  const highest = Math.max(0, ...Object.values(state.vented));
  if (highest > 0) for (const [id, at] of Object.entries(state.vented)) if (at === highest) earned[id] = at + LAST_OUT_BONUS;
  const scores = { ...state.scores };
  for (const [id, points] of Object.entries(earned)) scores[id] = (scores[id] ?? 0) + points;
  return { state: { ...state, phase: "result", blew, earned, scores }, timer: RESULT_MS };
}

/** The round ends early once nobody is left in it. */
function checkEmpty(state: State, ctx: Context): Step<State> {
  if (state.phase === "rising" && stillIn(state, ctx.players).length === 0) return endRound(state, false);
  return { state };
}

/** Scores for the Players still here, 0 for anyone who never scored. */
function present(scores: Readonly<Record<string, number>>, players: readonly Player[]): Record<string, number> {
  return Object.fromEntries(players.map((p) => [p.id, scores[p.id] ?? 0]));
}

export default defineGame<State, Action>({
  about: {
    title: "Full Steam",
    players: { min: 3, max: 16 },
    look: { colors: { background: "#1c1714", surface: "#2f2621", text: "#f6ead7", accent: "#f2994a" }, font: "poster", corners: "soft" },
  },

  start(ctx) {
    const empty: State = {
      round: 0,
      phase: "briefing",
      pressure: 0,
      burst: BURST_MAX,
      hint: { low: 0, high: HINT_WIDTH },
      engineer: null,
      playing: [],
      vented: {},
      blew: false,
      earned: {},
      scores: {},
      order: ctx.rng.shuffle(ctx.players.map((p) => p.id)),
    };
    return startRound(empty, 0, ctx);
  },

  onAction(state, player, action, ctx) {
    switch (action.type) {
      case "vent":
        if (state.phase !== "rising" || !stillIn(state, ctx.players).includes(player.id)) return { state };
        return checkEmpty({ ...state, vented: { ...state.vented, [player.id]: state.pressure } }, ctx);
    }
  },

  onTimer(state, ctx) {
    switch (state.phase) {
      case "briefing": {
        // If everyone in the round has left meanwhile, there is nobody to rise for.
        const rising: State = { ...state, phase: "rising" };
        return stillIn(rising, ctx.players).length === 0 ? endRound(rising, false) : { state: rising, timer: TICK_MS };
      }
      case "rising": {
        const pressure = state.pressure + ctx.rng.int(RISE_MIN, RISE_MAX);
        if (pressure >= state.burst) return endRound({ ...state, pressure: state.burst }, true);
        return { state: { ...state, pressure }, timer: TICK_MS };
      }
      case "result":
        if (state.round + 1 >= ROUNDS) return { state, end: { scores: present(state.scores, ctx.players) } };
        return startRound(state, state.round + 1, ctx);
    }
  },

  onJoin(state, player) {
    const order = [...state.order, player.id];
    // Before the pressure rises, a newcomer is in this round; otherwise they wait for the next one.
    if (state.phase === "briefing") return { state: { ...state, order, playing: [...state.playing, player.id] } };
    return { state: { ...state, order } };
  },

  // Someone who leaves is no longer at risk; if they were the last one in, the round is over.
  // Points they banked stay on the scoreboard, but only Players still here are listed.
  onLeave: (state, _player, ctx) => checkEmpty(state, ctx),

  screen(state, players) {
    const name = (id: string | null) => players.find((p) => p.id === id)?.name ?? "Nobody";
    const heading = { kind: "text" as const, tone: "quiet" as const, text: `Round ${state.round + 1} of ${ROUNDS}` };
    switch (state.phase) {
      case "briefing":
        return {
          parts: [
            heading,
            { kind: "text", size: "huge", text: "Stoke the boiler" },
            {
              kind: "text",
              size: "big",
              tone: "accent",
              text: state.engineer === null ? "No Engineer this round" : `${name(state.engineer)} is the Engineer`,
            },
            { kind: "text", text: "The Engineer's phone says roughly when it bursts. Ask them. They might lie." },
            gauge(state),
            { kind: "timer" },
          ],
        };
      case "rising":
        return {
          parts: [
            heading,
            { kind: "text", size: "big", tone: "accent", text: state.engineer === null ? "Vent on your phone before it bursts" : `Engineer: ${name(state.engineer)}` },
            // Side by side, so sixteen Players don't push the gauge and the names below readable.
            { kind: "row", parts: [gauge(state), { kind: "playerList", players: listed(state, players) }] },
          ],
        };
      case "result":
        return {
          parts: [
            heading,
            state.blew
              ? { kind: "text", size: "huge", tone: "bad", text: `BOOM at ${state.burst}` }
              : { kind: "text", size: "huge", tone: "good", text: `Everyone got out. It would have burst at ${state.burst}` },
            {
              kind: "text",
              tone: "quiet",
              text: state.engineer === null ? `The safe range was ${state.hint.low} to ${state.hint.high}` : `${name(state.engineer)} was told ${state.hint.low} to ${state.hint.high}`,
            },
            // Each phone says what its Player earned; the Screen keeps to the totals, beside the gauge.
            {
              kind: "row",
              parts: [gauge(state), { kind: "scoreboard", title: state.round + 1 >= ROUNDS ? "Final scores" : "Scores so far", scores: present(state.scores, players) }],
            },
          ],
        };
    }
  },

  controller(state, player) {
    const engineer = state.engineer === player.id;
    const secret = { kind: "text" as const, tone: "accent" as const, text: `You're the Engineer. It bursts between ${state.hint.low} and ${state.hint.high}.` };
    const playing = state.playing.includes(player.id);
    switch (state.phase) {
      case "briefing":
        if (engineer) return { parts: [{ kind: "timer" }, secret, { kind: "text", text: "Tell the others, or don't. Nobody else knows." }] };
        return { parts: [{ kind: "timer" }, { kind: "text", size: "big", text: "Get ready to vent" }, { kind: "text", tone: "quiet", text: "Watch the gauge on the Screen, and grill the Engineer." }] };
      case "rising": {
        if (!playing) return { parts: [{ kind: "text", size: "big", text: "You're in from the next round" }, { kind: "text", tone: "quiet", text: "Watch the gauge on the Screen." }] };
        const at = state.vented[player.id];
        if (at !== undefined) return { parts: [{ kind: "text", size: "big", tone: "good", text: `You got out at ${at}` }, { kind: "text", tone: "quiet", text: "Now watch the others sweat." }] };
        return {
          parts: [
            ...(engineer ? [secret] : []),
            { kind: "text", size: "huge", text: String(state.pressure) },
            { kind: "button", label: `Vent and bank ${state.pressure}`, action: { type: "vent" } },
            { kind: "text", tone: "quiet", text: "Stay in and it keeps climbing. Stay in too long and you get nothing." },
          ],
        };
      }
      case "result": {
        if (!playing) return { parts: [{ kind: "text", size: "big", text: "You're in from the next round" }] };
        const points = state.earned[player.id] ?? 0;
        const at = state.vented[player.id];
        return {
          parts: [
            at === undefined
              ? { kind: "text", size: "big", tone: "bad", text: "Caught in the blast: nothing this round" }
              : { kind: "text", size: "big", tone: "good", text: `+${points}${points > at ? `, with ${LAST_OUT_BONUS} for getting out last` : ""}` },
            { kind: "text", tone: "quiet", text: "Look at the Screen." },
          ],
        };
      }
    }
  },
});

/** Each Player and how they're doing while the pressure rises, for the Screen. */
function listed(state: State, players: readonly Player[]) {
  return players.map((p) => {
    const at = state.vented[p.id];
    if (!state.playing.includes(p.id)) return { id: p.id, note: "joins next round" };
    if (at !== undefined) return { id: p.id, mark: "done" as const, note: `out at ${at}` };
    // No mark: the Kit's marks mean "their turn" or "waiting for them", and here nobody is waited for.
    return { id: p.id, note: "still in" };
  });
}

// ---------------------------------------------------------------------------------------------
// The gauge

const CX = 360;
const CY = 370;
const R = 240;
/** The gauge reads from 0 to this. The boiler never bursts above it. */
const DIAL_MAX = BURST_MAX;

/** Where `value` sits on the dial, at `radius` from its centre. 0 is far left, DIAL_MAX far right. */
function onDial(value: number, radius: number): { x: number; y: number } {
  const angle = Math.PI * (1 - Math.min(value, DIAL_MAX) / DIAL_MAX);
  return { x: Math.round(CX + radius * Math.cos(angle)), y: Math.round(CY - radius * Math.sin(angle)) };
}

/** An arc of the dial from `from` to `to`, as a path. */
function arc(from: number, to: number, radius: number): string {
  const a = onDial(from, radius);
  const b = onDial(to, radius);
  return `M ${a.x} ${a.y} A ${radius} ${radius} 0 0 1 ${b.x} ${b.y}`;
}

/**
 * The pressure gauge: a dial from 0 to 100, green to red, with its needle at the pressure. The
 * colours only say "higher is riskier": the burst point could be anywhere from 25 up. In the
 * result, a pointer marks the burst point.
 */
function gauge(state: State): { kind: "picture"; width: number; height: number; shapes: Shape<never>[] } {
  const bands: Shape<never>[] = [
    // A path is filled with the text colour unless told otherwise: the background keeps the arcs hollow.
    { shape: "path", d: arc(0, 40, R), stroke: "#57a773", strokeWidth: 36, fill: "background" },
    { shape: "path", d: arc(40, 70, R), stroke: "#e9c46a", strokeWidth: 36, fill: "background" },
    { shape: "path", d: arc(70, DIAL_MAX, R), stroke: "#d1495b", strokeWidth: 36, fill: "background" },
  ];
  const marks: Shape<never>[] = [];
  for (let v = 0; v <= DIAL_MAX; v += 10) {
    const outer = onDial(v, R - 24);
    const inner = onDial(v, R - 46);
    const label = onDial(v, R - 76);
    marks.push({ shape: "line", x1: outer.x, y1: outer.y, x2: inner.x, y2: inner.y, stroke: "text", strokeWidth: 4 });
    marks.push({ shape: "label", x: label.x, y: label.y + 10, text: String(v), size: 26, align: "middle", fill: "text" });
  }
  const tip = onDial(state.pressure, R - 30);
  // In the result, a red pointer outside the dial marks where the boiler burst, or would have.
  const marker: Shape<never>[] = [];
  if (state.phase === "result") {
    const a = onDial(state.burst, R + 20);
    const b = onDial(state.burst - 2, R + 66);
    const c = onDial(state.burst + 2, R + 66);
    marker.push({ shape: "polygon", points: [a.x, a.y, b.x, b.y, c.x, c.y], fill: "#d1495b", stroke: "text", strokeWidth: 3 });
  }
  return {
    kind: "picture",
    width: 720,
    height: 420,
    shapes: [
      ...bands,
      ...marks,
      ...marker,
      { shape: "line", x1: CX, y1: CY, x2: tip.x, y2: tip.y, stroke: "accent", strokeWidth: 10 },
      { shape: "circle", x: CX, y: CY, r: 22, fill: "accent", stroke: "text", strokeWidth: 4 },
      { shape: "label", x: CX, y: CY - 70, text: String(state.pressure), size: 64, align: "middle", fill: "text" },
    ],
  };
}
