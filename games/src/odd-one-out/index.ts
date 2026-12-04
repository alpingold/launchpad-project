/**
 * Odd One Out: a hidden-word game for 4 to 12.
 *
 * Four rounds. Each round everyone's phone shows the same secret word, except one Player's: the Odd
 * One only sees the category ("Food"). Everyone writes a one-word clue at the same time, and the
 * clues go up on the Screen beside the names. Then everyone votes for who they think the Odd One is.
 *
 * Caught (the most votes, alone), the Odd One can still pick the secret word from four on their
 * phone. Points: one for every vote on the Odd One; three for an Odd One who isn't caught, two for
 * one who is caught but picks the word. So a clue must be close enough to show you know the word,
 * and vague enough not to give it away.
 *
 * Late joiners are welcome from the next round. A round whose Odd One leaves is called off.
 */
import { defineGame, type ButtonPart, type Context, type ControllerPart, type Player, type PlayerListPart, type Step } from "@boilergames/sdk/v1";

export const ROUNDS = 4;
export const CLUE_MS = 60_000;
export const VOTE_MS = 45_000;
export const GUESS_MS = 20_000;
export const REVEAL_MS = 10_000;
/** One word, or a short compound. */
export const MAX_CLUE = 24;
/** Points: a vote on the Odd One; an Odd One not caught; a caught Odd One who picks the word. */
export const VOTE_POINTS = 1;
export const ESCAPE_POINTS = 3;
export const GUESS_POINTS = 2;
/** How many words the caught Odd One chooses from. */
export const GUESS_CHOICES = 4;

/** Each category's words. Every word is in one category only, and each category has at least four. */
export const CATEGORIES: readonly { readonly name: string; readonly words: readonly string[] }[] = [
  { name: "Food", words: ["pizza", "sushi", "tacos", "pancakes", "ramen", "burgers", "popcorn", "nachos"] },
  { name: "Animals", words: ["penguin", "giraffe", "octopus", "kangaroo", "owl", "shark", "camel", "squirrel"] },
  { name: "Sports", words: ["basketball", "tennis", "swimming", "bowling", "golf", "hockey", "volleyball", "skiing"] },
  { name: "Jobs", words: ["firefighter", "dentist", "chef", "pilot", "teacher", "lifeguard", "plumber", "barber"] },
  { name: "Weather", words: ["thunderstorm", "tornado", "blizzard", "rainbow", "heatwave", "fog", "hail"] },
  { name: "Instruments", words: ["guitar", "drums", "violin", "piano", "trumpet", "harmonica", "saxophone", "banjo"] },
  { name: "In the kitchen", words: ["toaster", "blender", "microwave", "fridge", "kettle", "frying pan", "whisk", "oven mitt"] },
  { name: "Holidays", words: ["Halloween", "Thanksgiving", "New Year's Eve", "Valentine's Day", "Fourth of July", "April Fools' Day"] },
  { name: "Getting around", words: ["bicycle", "helicopter", "submarine", "skateboard", "train", "hot air balloon", "scooter", "canoe"] },
  { name: "Clothes", words: ["hoodie", "flip-flops", "tuxedo", "raincoat", "pajamas", "sweater", "overalls", "scarf"] },
  { name: "Fruit", words: ["banana", "watermelon", "pineapple", "mango", "lemon", "strawberry", "coconut", "grapes"] },
  { name: "Superpowers", words: ["flying", "invisibility", "mind reading", "time travel", "super strength", "teleporting"] },
  { name: "Desserts", words: ["cheesecake", "ice cream", "brownies", "donuts", "apple pie", "cupcakes", "s'mores"] },
  { name: "School subjects", words: ["chemistry", "history", "calculus", "art", "biology", "physics", "economics", "music"] },
  { name: "Camping", words: ["campfire", "tent", "marshmallows", "flashlight", "sleeping bag", "mosquito", "compass"] },
  { name: "Chores", words: ["laundry", "washing dishes", "vacuuming", "taking out the trash", "mowing the lawn", "making the bed"] },
  { name: "At the beach", words: ["sandcastle", "sunscreen", "seagull", "surfboard", "beach towel", "waves", "seashell"] },
  { name: "Space", words: ["rocket", "moon", "alien", "black hole", "comet", "satellite", "astronaut", "Mars"] },
  { name: "Around the house", words: ["couch", "bathtub", "staircase", "doorbell", "chimney", "garage", "mailbox", "attic"] },
  { name: "Feelings", words: ["jealous", "nervous", "proud", "bored", "excited", "embarrassed", "grumpy", "homesick"] },
];

type Phase = "clue" | "vote" | "guess" | "reveal";

export interface State {
  readonly round: number;
  readonly phase: Phase;
  /** This round's category, as a place in CATEGORIES, and its secret word. */
  readonly category: number;
  readonly word: string;
  /** This round's Odd One, by Player id. */
  readonly odd: string;
  /** Who is taking part this round: everyone here when it started. */
  readonly playing: readonly string[];
  /** This round's clues, by Player id. */
  readonly clues: Readonly<Record<string, string>>;
  /** This round's votes: voter id to the id of the Player they named. */
  readonly votes: Readonly<Record<string, string>>;
  /** The words the caught Odd One chooses from, shuffled; the secret word is one of them. */
  readonly choices: readonly string[];
  /** What the caught Odd One picked; null if they weren't caught, or didn't pick in time. */
  readonly guess: string | null;
  /** How the round ended, for the reveal. */
  readonly outcome: "escaped" | "caught" | "left";
  /** What each Player scored in the round just shown, by Player id. */
  readonly earned: Readonly<Record<string, number>>;
  /** Points from every round so far, by Player id. */
  readonly scores: Readonly<Record<string, number>>;
  /** Who is the Odd One when: those who started, shuffled, then joiners as they came. */
  readonly order: readonly string[];
  /** The categories in the order the rounds use them, shuffled once. */
  readonly deck: readonly number[];
}

export type Action =
  | { readonly type: "clue"; readonly text: string }
  | { readonly type: "vote"; readonly for: string }
  | { readonly type: "guess"; readonly word: string };

const here = (players: readonly Player[], id: string) => players.some((p) => p.id === id);

/** Whether a clue holds the secret word: "Pizza!" or "pizzas" for "pizza". */
export function givesAway(clue: string, word: string): boolean {
  const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
  return plain(word) !== "" && plain(clue).includes(plain(word));
}

/** Those taking part this round who are still here. */
function active(state: State, players: readonly Player[]): string[] {
  return state.playing.filter((id) => here(players, id));
}

/** Who `voter` may vote for: everyone else taking part and still here. */
function suspects(state: State, voter: string, players: readonly Player[]): string[] {
  return active(state, players).filter((id) => id !== voter);
}

function startRound(state: State, round: number, ctx: Context): Step<State> {
  const present = state.order.filter((id) => here(ctx.players, id));
  const odd = present[round % present.length] ?? ctx.players[0]?.id ?? "";
  const category = state.deck[round % state.deck.length] ?? 0;
  const words = CATEGORIES[category]?.words ?? [];
  const word = ctx.rng.pick(words);
  const others = ctx.rng.shuffle(words.filter((w) => w !== word)).slice(0, GUESS_CHOICES - 1);
  return {
    state: {
      ...state,
      round,
      phase: "clue",
      category,
      word,
      odd,
      playing: ctx.players.map((p) => p.id),
      clues: {},
      votes: {},
      choices: ctx.rng.shuffle([word, ...others]),
      guess: null,
      outcome: "escaped",
      earned: {},
    },
    timer: CLUE_MS,
  };
}

/** Scores the round and shows the reveal. */
function reveal(state: State, outcome: State["outcome"], guess: string | null): Step<State> {
  const earned: Record<string, number> = {};
  for (const id of state.playing) earned[id] = 0;
  if (outcome !== "left") {
    for (const [voter, named] of Object.entries(state.votes)) if (named === state.odd) earned[voter] = (earned[voter] ?? 0) + VOTE_POINTS;
    if (outcome === "escaped") earned[state.odd] = (earned[state.odd] ?? 0) + ESCAPE_POINTS;
    if (outcome === "caught" && guess === state.word) earned[state.odd] = (earned[state.odd] ?? 0) + GUESS_POINTS;
  }
  const scores = { ...state.scores };
  for (const [id, points] of Object.entries(earned)) scores[id] = (scores[id] ?? 0) + points;
  return { state: { ...state, phase: "reveal", outcome, guess, earned, scores }, timer: REVEAL_MS };
}

/** The votes are in: the Odd One is caught if they alone have the most. */
function count(state: State, ctx: Context): Step<State> {
  const received: Record<string, number> = {};
  for (const named of Object.values(state.votes)) received[named] = (received[named] ?? 0) + 1;
  const top = Math.max(0, ...Object.values(received));
  const leaders = Object.keys(received).filter((id) => received[id] === top);
  const caught = top > 0 && leaders.length === 1 && leaders[0] === state.odd && here(ctx.players, state.odd);
  if (!caught) return reveal(state, "escaped", null);
  return { state: { ...state, phase: "guess" }, timer: GUESS_MS };
}

/** Moves on once nobody still here is being waited for. */
function advance(state: State, ctx: Context): Step<State> {
  if (!here(ctx.players, state.odd) && state.phase !== "reveal") return reveal(state, "left", null);
  const waiting = active(state, ctx.players);
  if (state.phase === "clue" && waiting.every((id) => id in state.clues)) return { state: { ...state, phase: "vote" }, timer: VOTE_MS };
  if (state.phase === "vote" && waiting.every((id) => id in state.votes)) return count(state, ctx);
  return { state };
}

/** Scores for the Players still here, 0 for anyone who never scored. */
function present(scores: Readonly<Record<string, number>>, players: readonly Player[]): Record<string, number> {
  return Object.fromEntries(players.map((p) => [p.id, scores[p.id] ?? 0]));
}

export default defineGame<State, Action>({
  about: {
    title: "Odd One Out",
    players: { min: 4, max: 12 },
    look: { colors: { background: "#14213d", surface: "#22325a", text: "#f1f1f1", accent: "#fca311" }, font: "rounded", corners: "round" },
  },

  start(ctx) {
    const first: State = {
      round: 0,
      phase: "clue",
      category: 0,
      word: "",
      odd: "",
      playing: [],
      clues: {},
      votes: {},
      choices: [],
      guess: null,
      outcome: "escaped",
      earned: {},
      scores: {},
      order: ctx.rng.shuffle(ctx.players.map((p) => p.id)),
      deck: ctx.rng.shuffle(CATEGORIES.map((_, i) => i)),
    };
    return startRound(first, 0, ctx);
  },

  onAction(state, player, action, ctx) {
    if (!active(state, ctx.players).includes(player.id)) return { state };
    switch (action.type) {
      case "clue": {
        const clue = action.text.trim();
        // The word itself would give the round away: such a clue is refused, and the phone says so.
        if (state.phase !== "clue" || clue === "" || givesAway(clue, state.word)) return { state };
        return advance({ ...state, clues: { ...state.clues, [player.id]: clue.slice(0, MAX_CLUE) } }, ctx);
      }
      case "vote":
        if (state.phase !== "vote" || !suspects(state, player.id, ctx.players).includes(action.for)) return { state };
        return advance({ ...state, votes: { ...state.votes, [player.id]: action.for } }, ctx);
      case "guess":
        if (state.phase !== "guess" || player.id !== state.odd || !state.choices.includes(action.word)) return { state };
        return reveal(state, "caught", action.word);
    }
  },

  onTimer(state, ctx) {
    switch (state.phase) {
      case "clue":
        // Whoever didn't write a clue in time is shown without one, and can still be voted for.
        return { state: { ...state, phase: "vote" }, timer: VOTE_MS };
      case "vote":
        return count(state, ctx);
      case "guess":
        return reveal(state, "caught", null);
      case "reveal":
        if (state.round + 1 >= ROUNDS) return { state, end: { scores: present(state.scores, ctx.players) } };
        return startRound(state, state.round + 1, ctx);
    }
  },

  // A newcomer waits for the next round, and takes their turn as the Odd One after everyone before them.
  onJoin: (state, player) => ({ state: { ...state, order: [...state.order, player.id] } }),

  // Someone who leaves is no longer waited for; if they were the Odd One, the round is called off.
  onLeave: (state, _player, ctx) => advance(state, ctx),

  screen(state, players) {
    const name = (id: string) => players.find((p) => p.id === id)?.name ?? "Someone who left";
    const heading = { kind: "text" as const, tone: "quiet" as const, text: `Round ${state.round + 1} of ${ROUNDS}` };
    const category = { kind: "text" as const, size: "big" as const, text: `Category: ${CATEGORIES[state.category]?.name ?? ""}` };
    const inRound = players.filter((p) => state.playing.includes(p.id));
    switch (state.phase) {
      case "clue":
        return {
          parts: [
            heading,
            category,
            { kind: "text", size: "huge", tone: "accent", text: "Everyone knows the word but one" },
            { kind: "text", text: "Write a one-word clue on your phone. Close enough to prove you know it, vague enough not to give it away." },
            { kind: "timer" },
            { kind: "playerList", players: inRound.map((p) => ({ id: p.id, mark: p.id in state.clues ? ("done" as const) : ("waiting" as const) })) },
          ],
        };
      case "vote":
        return {
          parts: [
            heading,
            category,
            { kind: "text", size: "huge", tone: "accent", text: "Who is the Odd One?" },
            { kind: "timer" },
            clueList(state, inRound, (id) => (id in state.votes ? "done" : "waiting")),
          ],
        };
      case "guess":
        return {
          parts: [
            heading,
            category,
            { kind: "text", size: "huge", tone: "good", text: `Caught: ${name(state.odd)} is the Odd One` },
            { kind: "text", size: "big", text: "But if they can pick the secret word, they still score" },
            { kind: "timer" },
            clueList(state, inRound, (id) => (id === state.odd ? "active" : undefined)),
          ],
        };
      case "reveal": {
        const told =
          state.outcome === "left"
            ? "The Odd One left, so this round doesn't count"
            : state.outcome === "escaped"
              ? `${name(state.odd)} was the Odd One, and got away with it`
              : state.guess === state.word
                ? `${name(state.odd)} was caught, but picked the word`
                : `${name(state.odd)} was caught${state.guess === null ? "" : `, and guessed "${state.guess}"`}`;
        return {
          parts: [
            heading,
            { kind: "text", size: "big", text: `The word was` },
            { kind: "text", size: "huge", tone: "accent", text: state.word },
            { kind: "text", size: "big", tone: state.outcome === "escaped" ? "bad" : "good", text: told },
            // One list, with everyone's total in it: a scoreboard beside it would make 12 too small to read.
            clueList(state, inRound, () => undefined, true),
          ],
        };
      }
    }
  },

  controller(state, player, players) {
    const timer = { kind: "timer" as const };
    if (!state.playing.includes(player.id)) return { parts: [{ kind: "text", size: "big", text: "You're in from the next round" }, { kind: "text", tone: "quiet", text: "Watch the Screen and work out who the Odd One is." }] };
    const odd = player.id === state.odd;
    const categoryName = CATEGORIES[state.category]?.name ?? "";
    // What this Player knows all round: the word, or only the category.
    const secret: ControllerPart<Action> = odd
      ? { kind: "text", size: "big", tone: "accent", text: `You're the Odd One. The category is ${categoryName}. Blend in.` }
      : { kind: "text", size: "big", text: `The secret word is: ${state.word}` };
    switch (state.phase) {
      case "clue": {
        const mine = state.clues[player.id];
        if (mine !== undefined) return { parts: [timer, secret, { kind: "text", text: `Your clue: "${mine}". Waiting for the others.` }] };
        return {
          parts: [
            timer,
            secret,
            { kind: "textInput", action: { type: "clue" }, placeholder: "One-word clue", maxLength: MAX_CLUE },
            ...(odd ? [] : [{ kind: "text" as const, tone: "quiet" as const, text: "Not the word itself: that would give it away." }]),
          ],
        };
      }
      case "vote": {
        if (player.id in state.votes) return { parts: [timer, secret, { kind: "text", text: "Vote counted." }] };
        const buttons: ButtonPart<Action>[] = suspects(state, player.id, players).map((id) => ({
          kind: "button",
          label: `${players.find((p) => p.id === id)?.name ?? ""}: ${state.clues[id] ?? "no clue"}`,
          action: { type: "vote", for: id },
        }));
        const rows: ControllerPart<Action>[] = [];
        for (let i = 0; i < buttons.length; i += 2) rows.push({ kind: "row", parts: buttons.slice(i, i + 2) });
        return { parts: [timer, secret, { kind: "text", text: odd ? "Vote too, so you don't stand out." : "Who is the Odd One?" }, ...rows] };
      }
      case "guess":
        if (!odd) return { parts: [timer, { kind: "text", size: "big", text: "The Odd One is guessing the word" }] };
        return {
          parts: [
            timer,
            { kind: "text", size: "big", tone: "accent", text: "You were caught. Which was the secret word?" },
            ...state.choices.map((word): ButtonPart<Action> => ({ kind: "button", label: word, action: { type: "guess", word } })),
          ],
        };
      case "reveal": {
        const points = state.earned[player.id] ?? 0;
        return {
          parts: [
            points > 0 ? { kind: "text", size: "big", tone: "good", text: `+${points} this round` } : { kind: "text", size: "big", text: "No points this round" },
            { kind: "text", tone: "quiet", text: "Look at the Screen." },
          ],
        };
      }
    }
  },
});

/**
 * Everyone in the round with their clue, for the Screen. `mark` says who is waited for; with
 * `votes`, for the reveal, each also shows how many votes they got and their total, and the Odd
 * One is named.
 */
function clueList(state: State, players: readonly Player[], mark: (id: string) => "waiting" | "done" | "active" | undefined, votes = false): PlayerListPart {
  return {
    kind: "playerList",
    players: players.map((p) => {
      const clue = state.clues[p.id];
      const got = Object.values(state.votes).filter((named) => named === p.id).length;
      // At the reveal (`votes`), the Odd One is named on their tile.
      const said = `${votes && p.id === state.odd ? "Odd One, " : ""}${clue === undefined ? "no clue" : `"${clue}"`}`;
      const note = votes ? `${said}, ${got === 1 ? "1 vote" : `${got} votes`}, ${state.scores[p.id] ?? 0} in all` : said;
      const m = mark(p.id);
      return m === undefined ? { id: p.id, note } : { id: p.id, mark: m, note };
    }),
  };
}
