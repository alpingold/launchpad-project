/**
 * How the last Match ended, in the words the site shows: the Screen's Lobby lists it for the room,
 * and each phone picks its own Player's line out of it. One place, so the two can't disagree about
 * who won.
 */
import type { MatchResult } from "@boilergames/protocol";

export interface Standing {
  /** The Seat's id. */
  readonly id: string;
  readonly name: string;
  readonly score: number;
  /** 1 for the top score. Equal scores share a place, and the place after them counts them all. */
  readonly place: number;
}

export interface ResultSummary {
  /** Which Game, and how its Match ended. */
  readonly headline: string;
  readonly winners: readonly { readonly id: string; readonly name: string }[];
  /** "Marco wins", or null when nobody won. */
  readonly wonLine: string | null;
  /** Every score, highest first. Empty when the Game gave none. */
  readonly standings: readonly Standing[];
}

const ENDED = { finished: "finished", stopped: "was stopped", broken: "broke", tooFewPlayers: "ended: too few Players were left" } as const;

export function summarise(result: MatchResult, names: ReadonlyMap<string, string>): ResultSummary {
  const name = (id: string) => names.get(id) ?? "a Player who left";
  const scores = Object.entries(result.scores ?? {}).sort((a, b) => b[1] - a[1]);
  const standings = scores.map(([id, score]) => ({ id, name: name(id), score, place: 1 + scores.filter(([, other]) => other > score).length }));
  // The Game's own winners; left out, the top score wins (the SDK's MatchEnd promises this).
  const winners = (result.winners ?? standings.filter((standing) => standing.place === 1).map((standing) => standing.id)).map((id) => ({ id, name: name(id) }));
  const wonLine = winners.length === 0 ? null : `${winners.map((winner) => winner.name).join(" and ")} ${winners.length === 1 ? "wins" : "win"}`;
  return { headline: `${result.title} ${ENDED[result.reason]}`, winners, wonLine, standings };
}
