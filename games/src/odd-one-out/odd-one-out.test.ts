// Odd One Out, played to its end by the simulator; who sees the secret word; and its scoring.
import { simulate, startMatch, type Match } from "@boilergames/sdk/v1/engine";
import { describe, expect, test } from "vitest";
import oddOneOut, { CATEGORIES, ESCAPE_POINTS, GUESS_CHOICES, GUESS_POINTS, ROUNDS, VOTE_POINTS, type State } from "./index.js";

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

describe("the simulator plays it to its end", () => {
  test.each(SEEDS)("with the fewest Players, seed %i", (seed) => {
    expect(simulate(oddOneOut, { players: 4, seed })).toMatchObject({ ok: true, problems: [] });
  });

  test.each(SEEDS)("with the most Players, seed %i", (seed) => {
    expect(simulate(oddOneOut, { players: 12, seed })).toMatchObject({ ok: true, problems: [] });
  });

  test.each(SEEDS)("with the most Players, six of them leaving, seed %i", (seed) => {
    expect(simulate(oddOneOut, { players: 12, seed, leavers: 6 })).toMatchObject({ ok: true, problems: [] });
  });

  test.each(SEEDS)("with joiners, who join from the next round, seed %i", (seed) => {
    expect(simulate(oddOneOut, { players: 4, seed, joiners: 8 })).toMatchObject({ ok: true, problems: [] });
  });
});

test("every category has enough words to choose from, and no word is in two categories", () => {
  for (const category of CATEGORIES) expect(category.words.length).toBeGreaterThanOrEqual(GUESS_CHOICES);
  const all = CATEGORIES.flatMap((c) => c.words.map((w) => w.toLowerCase()));
  expect(new Set(all).size).toBe(all.length);
});

const players = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `p${i + 1}`, name: `Player ${i + 1}` }));
const ids = (count: number) => players(count).map((p) => p.id);

function begin(count: number, seed = 4): Match {
  const begun = startMatch(oddOneOut, { players: players(count), seed });
  if (!begun.ok) throw new Error(begun.why);
  return begun.match;
}

const state = (match: Match) => match.snapshot().state as State;

/** Everyone writes a clue. */
function clue(match: Match, count: number): void {
  for (const id of ids(count)) match.act(id, { type: "clue", text: `clue-${id}` });
}

test("every phone but the Odd One's shows the word; the Screen shows it only at the reveal", () => {
  for (const seed of SEEDS) {
    const match = begin(5, seed);
    const { word, odd } = state(match);
    const quoted = JSON.stringify(word);
    const shows = (view: unknown) => JSON.stringify(view).includes(`The secret word is: ${word}`);
    for (const [id, view] of Object.entries(match.views().controllers)) expect(shows(view)).toBe(id !== odd);
    expect(JSON.stringify(match.views().screen)).not.toContain(quoted);
    clue(match, 5);
    // Voting: still nothing on the Screen, and the Odd One's phone still has only the category.
    expect(state(match).phase).toBe("vote");
    expect(JSON.stringify(match.views().screen)).not.toContain(quoted);
    expect(JSON.stringify(match.views().controllers[odd])).not.toContain(word);
  }
});

test("each round has a different Odd One while there are Players who haven't been one", () => {
  const match = begin(6);
  const odds: string[] = [];
  for (let round = 0; round < ROUNDS; round++) {
    odds.push(state(match).odd);
    match.timerFired(); // no clues
    match.timerFired(); // no votes: nobody is caught
    match.timerFired(); // the reveal
  }
  expect(new Set(odds).size).toBe(ROUNDS);
});

test("a vote on the Odd One is a point; an Odd One who isn't caught gets three", () => {
  const match = begin(4);
  const { odd } = state(match);
  const others = ids(4).filter((id) => id !== odd);
  clue(match, 4);
  // One vote on the Odd One, the rest on someone else: they aren't caught.
  match.act(others[0]!, { type: "vote", for: odd });
  match.act(others[1]!, { type: "vote", for: others[2]! });
  match.act(others[2]!, { type: "vote", for: others[1]! });
  match.act(odd, { type: "vote", for: others[1]! });
  expect(state(match)).toMatchObject({ phase: "reveal", outcome: "escaped" });
  expect(state(match).earned).toEqual({ [others[0]!]: VOTE_POINTS, [others[1]!]: 0, [others[2]!]: 0, [odd]: ESCAPE_POINTS });
});

test("a caught Odd One picks from four words, the secret word among them, and scores for picking it", () => {
  const match = begin(4);
  const { odd, word } = state(match);
  const others = ids(4).filter((id) => id !== odd);
  clue(match, 4);
  for (const id of others) match.act(id, { type: "vote", for: odd });
  match.act(odd, { type: "vote", for: others[0]! });
  expect(state(match).phase).toBe("guess");
  expect(state(match).choices).toHaveLength(GUESS_CHOICES);
  expect(state(match).choices).toContain(word);
  // Only the Odd One can pick.
  expect(match.act(others[0]!, { type: "guess", word })).toMatchObject({ status: "ignored" });
  match.act(odd, { type: "guess", word });
  expect(state(match)).toMatchObject({ phase: "reveal", outcome: "caught", guess: word });
  expect(state(match).earned[odd]).toBe(GUESS_POINTS);
  for (const id of others) expect(state(match).earned[id]).toBe(VOTE_POINTS);
  expect(match.views().screen.parts).toEqual(expect.arrayContaining([{ kind: "text", size: "huge", tone: "accent", text: word }]));
});

test("a tie at the top lets the Odd One escape", () => {
  const match = begin(4);
  const { odd } = state(match);
  const others = ids(4).filter((id) => id !== odd);
  clue(match, 4);
  match.act(others[0]!, { type: "vote", for: odd });
  match.act(others[1]!, { type: "vote", for: odd });
  match.act(others[2]!, { type: "vote", for: others[0]! });
  match.act(odd, { type: "vote", for: others[0]! });
  expect(state(match)).toMatchObject({ phase: "reveal", outcome: "escaped" });
});

test("nobody can vote for themselves", () => {
  const match = begin(4);
  clue(match, 4);
  expect(match.act("p1", { type: "vote", for: "p1" })).toMatchObject({ status: "ignored" });
});

test("when the Odd One leaves, the round is called off and scores nothing", () => {
  const match = begin(5);
  const { odd } = state(match);
  match.setPlayers(players(5).filter((p) => p.id !== odd));
  expect(state(match)).toMatchObject({ phase: "reveal", outcome: "left" });
  expect(Object.values(state(match).earned).every((points) => points === 0)).toBe(true);
});

test("the Match ends after the last round's reveal, with the totals", () => {
  const match = begin(4);
  for (let round = 0; round < ROUNDS; round++) {
    match.timerFired();
    match.timerFired();
    expect(state(match).phase).toBe("reveal");
    const shown = match.timerFired();
    if (round < ROUNDS - 1) expect(shown).toMatchObject({ status: "running" });
    else expect(shown).toMatchObject({ status: "ended", reason: "finished" });
  }
});

test("a clue holding the secret word is refused", () => {
  const match = begin(4);
  const { odd, word } = state(match);
  const knower = ids(4).find((id) => id !== odd)!;
  // The phone offers the text box, so the Engine passes the clue on; the Game turns it down.
  match.act(knower, { type: "clue", text: `${word.toUpperCase()}!` });
  expect(state(match).clues).toEqual({});
  match.act(knower, { type: "clue", text: "something" });
  expect(state(match).clues).toEqual({ [knower]: "something" });
});
