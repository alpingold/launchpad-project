/**
 * Votes: a signed-in account's mark in favour of a Game in the Library, given or taken back, at
 * most one per Game, never for the account's own Game. There is no vote against a Game.
 *
 * A Vote is for a Game by its **Game id** (an Official game by its name), as the Library names it,
 * so it stays with the Game through every Version. Only a Game that is in the Library can be voted
 * for or asked about: an unpublished Game, a taken-down one and one that never existed all answer
 * the Library's own "not found", to the Game's owner too, so these routes tell nobody which private
 * Games exist. A Vote given while a Game was published stays with it while it is unpublished, unseen.
 *
 * One Vote per account is one per person only because sign-in admits only Purdue addresses, one
 * account each (sign-in.ts, purdueEmail): if sign-in ever opens wider, Votes need another guard.
 *
 * The count is public and comes with the Library's entries (library.ts). Whose Votes they are is
 * told to nobody: an account can only ask about its own.
 */
import { Router, type Request, type Response } from "express";
import type { Account } from "./db/accounts.js";
import type { Database } from "./db/database.js";
import { gameById, libraryGame } from "./db/games.js";
import { giveVote, hasVoted, takeBackVote, votesOf, type VoteSubject } from "./db/votes.js";
import type { OfficialGames } from "./games.js";
import { NO_SUCH_GAME } from "./library.js";

export interface VoteOptions {
  readonly database: Database;
  readonly official: OfficialGames;
  readonly signedIn: (request: Request, response: Response) => Account | undefined;
}

/**
 * Where the asker's own Vote for a Game stands; the Game's page draws one button for each.
 * "own": it is the asker's Game, which they can't Vote for.
 */
export type YourVote = "signed-out" | "own" | "given" | "not-given";

export function voteRoutes(options: VoteOptions): Router {
  const { database, official, signedIn } = options;
  const router = Router();

  // Who is asking decides every answer here, so no cache on the way may keep one.
  router.use("/api/library/:id/vote", (_request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    next();
  });

  /** The Game in the Library with this id, as what a Vote is for, and whose it is (nobody's, if Official). */
  function inLibrary(id: string): { readonly subject: VoteSubject; readonly ownerId: string | null } | undefined {
    if (official.listing.some((listing) => listing.id === id)) return { subject: { official: id }, ownerId: null };
    if (libraryGame(database, id) === undefined) return undefined;
    return { subject: { gameId: id }, ownerId: gameById(database, id)?.ownerId ?? null };
  }

  router.get("/api/library/:id/vote", (request, response) => {
    const game = inLibrary(String(request.params["id"]));
    if (game === undefined) return void response.status(404).json({ error: NO_SUCH_GAME });
    const account = signedIn(request, response);
    const yours: YourVote = account === undefined ? "signed-out" : game.ownerId === account.id ? "own" : hasVoted(database, account.id, game.subject) ? "given" : "not-given";
    response.json({ yours });
  });

  /** Giving (PUT) and taking back (DELETE) answer alike: the Game's Votes now, and where the asker's stands. */
  const change = (give: boolean) => (request: Request, response: Response) => {
    const account = signedIn(request, response);
    if (account === undefined) return void response.status(401).json({ error: "Sign in first." });
    const game = inLibrary(String(request.params["id"]));
    if (game === undefined) return void response.status(404).json({ error: NO_SUCH_GAME });
    if (game.ownerId === account.id) return void response.status(403).json({ error: "This is your Game, so you can't Vote for it." });
    if (give) giveVote(database, account.id, game.subject);
    else takeBackVote(database, account.id, game.subject);
    const yours: YourVote = give ? "given" : "not-given";
    response.json({ votes: votesOf(database, game.subject), yours });
  };
  router.put("/api/library/:id/vote", change(true));
  router.delete("/api/library/:id/vote", change(false));

  return router;
}
