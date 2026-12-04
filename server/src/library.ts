/**
 * The Library: every Official game (but those kept only for tests) and every published Game, each with its description, its
 * Creator's display name, its Votes and its counted plays. Read-only and public. (Giving a Vote is
 * votes.ts.)
 *
 * The list comes in the Library's own order: most Votes first, ties broken by most Counted plays.
 * Official games are ranked like any other Game. Games still level after that go by title, as the
 * Library page sorts them (client/src/library/shown.ts), so the Screen's Lobby, which shows this
 * list as it comes, has the same order as the page.
 *
 * A Game here is named by its **Game id** (an Official game by its name), which lasts: a Match is
 * started with an uploaded Game's published Version's id, which changes with every publish, and a
 * page people link to can't. `playId` is that id: what /screen?play= takes, and what the Screen's
 * Lobby, which reads this same list, starts a Match with.
 *
 * Neither route reads who is asking: a private Game is "not found" to everyone, its owner included
 * (they have /my/games), so the answer can't tell anyone which private Games exist.
 */
import { Router, type Response } from "express";
import type { Avatar } from "./avatars.js";
import type { Database } from "./db/database.js";
import { libraryGame, libraryGames, type LibraryRow } from "./db/games.js";
import { playsOf } from "./db/plays.js";
import { votesOf } from "./db/votes.js";
import type { Listing, OfficialGames } from "./games.js";

/**
 * The most published Games the Library lists: the first this many in the Library's own order, so
 * a Game with many Votes stays however old it is. The browser holds the whole list and searches it
 * itself: with a few hundred Games that is one small response and no search code on the server. If
 * the Library ever nears this cap, searching moves to the server.
 */
export const MAX_LIBRARY_GAMES = 500;

/** One Game in the Library. */
export interface LibraryEntry {
  /** The Game's id, or an Official game's name: the address of its page, /library/<id>. */
  readonly id: string;
  /** What /screen?play= takes: the published Version's id, or the Official game's name. */
  readonly playId: string;
  readonly title: string;
  readonly players: { readonly min: number; readonly max: number };
  readonly look?: unknown;
  readonly description: string;
  /** The Creator's display name, which is also where their Profile is (/profile/<name>); null for an Official game, which the site made. */
  readonly creator: string | null;
  /** The Creator's Avatar, as its seven choices (avatars.ts), drawn beside their name; null for an Official game. */
  readonly creatorAvatar: Avatar | null;
  /** How it was made (the glossary's "Made by"): "AI-made" when the site's AI made any of its Versions. */
  readonly madeBy: "Official" | "Uploaded" | "AI-made";
  /**
   * When the published Version was made, in seconds since 1970; null for an Official game, which
   * has no Versions. "Newest" sorts these last: they came with the site.
   */
  readonly publishedAt: number | null;
  /** How many accounts have given it their Vote. Never below zero: there is no vote against a Game. */
  readonly votes: number;
  /** Counted plays: approximate, since a Host's browser reports a Match's end. */
  readonly plays: number;
}

export interface LibraryOptions {
  readonly database: Database;
  readonly official: OfficialGames;
}

function officialEntry(database: Database, official: OfficialGames, listing: Listing): LibraryEntry {
  return {
    id: listing.id,
    playId: listing.id,
    title: listing.title,
    players: listing.players,
    ...(listing.look === undefined ? {} : { look: listing.look }),
    description: official.descriptions.get(listing.id) ?? "",
    creator: null,
    creatorAvatar: null,
    madeBy: "Official",
    publishedAt: null,
    votes: votesOf(database, { official: listing.id }),
    plays: playsOf(database, { official: listing.id }),
  };
}

export function uploadedEntry(row: LibraryRow): LibraryEntry {
  const { title, players, look } = row.about;
  return {
    id: row.gameId,
    playId: row.versionId,
    title,
    players,
    ...(look === undefined ? {} : { look }),
    description: row.description,
    creator: row.creator,
    creatorAvatar: row.creatorAvatar,
    madeBy: row.aiMade ? "AI-made" : "Uploaded",
    publishedAt: row.publishedAt,
    votes: row.votes,
    plays: row.plays,
  };
}

/** What every route about a Game in the Library says when there is none with that id. */
export const NO_SUCH_GAME = "There's no such Game in the Library.";

/** One fixed language and rule for titles: the one the Library page sorts them by. */
const titles = new Intl.Collator("en", { sensitivity: "base", numeric: true });

/**
 * The Library's list: every Game in the Library's own order, then cut to MAX_LIBRARY_GAMES published
 * Games. Sorted first and cut second, here and nowhere else, so what the cap leaves out is the end
 * of the order. The Official games are few and all stay.
 */
function libraryList(entries: LibraryEntry[]): LibraryEntry[] {
  entries.sort((a, b) => b.votes - a.votes || b.plays - a.plays || titles.compare(a.title, b.title) || a.id.localeCompare(b.id));
  let published = 0;
  return entries.filter((entry) => entry.madeBy === "Official" || ++published <= MAX_LIBRARY_GAMES);
}

export function libraryRoutes(options: LibraryOptions): Router {
  const { database, official } = options;
  const router = Router();

  // Asked again every time: a Game can be published, unpublished or taken down at any moment.
  router.get("/api/library", (_request, response) => {
    response.setHeader("Cache-Control", "no-cache");
    const listed = official.listing.filter((listing) => official.unlisted?.has(listing.id) !== true);
    response.json(libraryList([...listed.map((listing) => officialEntry(database, official, listing)), ...libraryGames(database).map(uploadedEntry)]));
  });

  const notFound = (response: Response) => {
    response.setHeader("Cache-Control", "no-store");
    response.status(404).json({ error: NO_SUCH_GAME });
  };

  router.get("/api/library/:id", (request, response) => {
    const id = String(request.params["id"]);
    // A Game kept for tests has no page: it isn't in the Library.
    const officialOne = official.listing.find((listing) => listing.id === id && official.unlisted?.has(id) !== true);
    if (officialOne !== undefined) {
      response.setHeader("Cache-Control", "no-cache");
      return void response.json(officialEntry(database, official, officialOne));
    }
    const row = libraryGame(database, id);
    if (row === undefined) return notFound(response);
    response.setHeader("Cache-Control", "no-cache");
    response.json(uploadedEntry(row));
  });

  return router;
}
