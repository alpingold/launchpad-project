/**
 * The Library's side of the site's API (server/src/library.ts): read-only and public, but for a
 * signed-in member's own Vote (server/src/votes.ts). A Game's title, description and Creator's name
 * are a stranger's text: React writes them into the page as text, never as markup.
 */
import type { Look } from "@boilergames/sdk/v1";
import { del, get, put, type Answer } from "../account/account-api.js";
import type { Avatar } from "../avatar/Avatar.js";

/** One Game in the Library, named by its Game id (an Official game by its name). */
export interface LibraryEntry {
  readonly id: string;
  /** What /screen?play= takes. */
  readonly playId: string;
  readonly title: string;
  readonly players: { readonly min: number; readonly max: number };
  /** A ready Version's Look: already checked for readable contrast by the Playtest. */
  readonly look?: Look;
  readonly description: string;
  /** The Creator's display name, which their Profile is found by (profileAddress); null for an Official game. */
  readonly creator: string | null;
  /** The Creator's Avatar, drawn beside their name; null for an Official game. */
  readonly creatorAvatar: Avatar | null;
  readonly madeBy: "Official" | "Uploaded" | "AI-made";
  /** Seconds since 1970; null for an Official game. */
  readonly publishedAt: number | null;
  /** How many accounts have given it their Vote. */
  readonly votes: number;
  readonly plays: number;
}

export const library = () => get<readonly LibraryEntry[]>("/api/library");
export const libraryEntry = (id: string) => get<LibraryEntry>(`/api/library/${encodeURIComponent(id)}`);

/** A Creator's Profile (server/src/profiles.ts): public, and nothing private is in it. */
export interface Profile {
  readonly name: string;
  readonly description: string;
  readonly avatar: Avatar;
  /** Their published Games, newest first. */
  readonly games: readonly LibraryEntry[];
}

export const profile = (name: string) => get<Profile>(`/api/profiles/${encodeURIComponent(name)}`);

/** Where a Creator's Profile is: its address ends in their display name. */
export const profileAddress = (name: string) => `/profile/${encodeURIComponent(name)}`;

/**
 * Where the visitor's own Vote for a Game stands. "own": it is their Game, which they can't Vote for.
 */
export type YourVote = "signed-out" | "own" | "given" | "not-given";

/** What giving a Vote or taking it back answers: the Game's Votes now, and where the visitor's stands. */
export interface VoteChanged {
  readonly votes: number;
  readonly yours: YourVote;
}

const voteOf = (id: string) => `/api/library/${encodeURIComponent(id)}/vote`;
export const yourVote = (id: string) => get<{ readonly yours: YourVote }>(voteOf(id));
export const giveVote = (id: string): Promise<Answer<VoteChanged>> => put(voteOf(id), {});
export const takeBackVote = (id: string): Promise<Answer<VoteChanged>> => del(voteOf(id));

/** A Game's Votes in two pieces: "64" and "Votes". Exact, unlike its plays: each is one row. */
export function votesFact(votes: number): { readonly count: string; readonly word: string } {
  return { count: votes.toLocaleString("en-US"), word: votes === 1 ? "Vote" : "Votes" };
}

/** Where hosting a Game starts: a Screen with a Room, offering it. */
export const hostAddress = (entry: LibraryEntry) => `/screen?play=${encodeURIComponent(entry.playId)}`;

/**
 * A Game's counted plays, in words. "About", because the Host's browser reports a Match's end, so the
 * count can only be approximate (the glossary's "Counted play"). Said in this one place, so the
 * wording can change in one place if the owner decides it otherwise.
 */
export function aboutPlays(plays: number): string {
  const { count, word } = playsFact(plays);
  return count === null ? word : `${count} ${word}`;
}

/** The same in two pieces, for a row that sets the number large over its word: "About 410" and "plays". Unplayed, there is no number. */
export function playsFact(plays: number): { readonly count: string | null; readonly word: string } {
  if (plays === 0) return { count: null, word: "Not played yet" };
  return { count: `About ${plays.toLocaleString("en-US")}`, word: plays === 1 ? "play" : "plays" };
}

/** "2 to 6 players", or "4 players" when it takes exactly that many. */
export function playerCount(players: LibraryEntry["players"]): string {
  const { count, word } = playersFact(players);
  return `${count} ${word}`;
}

/** The same in two pieces: "2 to 6" and "players". */
export function playersFact(players: LibraryEntry["players"]): { readonly count: string; readonly word: string } {
  if (players.min === players.max) return { count: `${players.min}`, word: players.min === 1 ? "player" : "players" };
  return { count: `${players.min} to ${players.max}`, word: "players" };
}

/** How it was made, in the words that come before who made it: "AI-made by", "Uploaded by". An Official game says it whole. */
export function madeByWords(entry: LibraryEntry): string {
  if (entry.madeBy === "Official") return "An Official game, made by BoilerGames";
  return entry.madeBy === "AI-made" ? "AI-made by" : "Uploaded by";
}
