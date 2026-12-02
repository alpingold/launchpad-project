/**
 * Profiles: a Creator's public page. GET /api/profiles/<display name> is their display name, their
 * Avatar, the description they wrote and their published Games, as the Library lists them. Public and
 * read-only, and the same answer whoever asks: nothing private is in it. The email least of all:
 * the query behind it (db/accounts.ts, publicAccountByNameKey) never reads that column.
 *
 * A Profile is found by its Creator's display name, which is unique (however its capitals are
 * typed: sign-in.ts, displayNameKey) and is already public wherever their Games are. So a "made by"
 * line links to the Profile with nothing added to it, and no account's id is ever told to anyone
 * else. When a Creator changes their name, their Profile moves to the new name.
 *
 * Every account that has picked a display name has a Profile, with or without published Games. An
 * account that hasn't picked one yet has nothing public to show, and is "not found" like an id that
 * never existed. Removing an account removes its Profile: the Profile is only columns of the
 * account's row, and its Games' rows (db/remove-account.ts).
 *
 * POST /api/me/description is how a Creator writes theirs: plain text, checked against the blocked
 * words when it is saved, because it is public at once. The page shows it as text, never as markup,
 * and never turns an address in it into a link (SPEC: no links, no pictures).
 *
 * POST /api/me/avatar is how they change their Avatar: seven choices, each within its range.
 */
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { blockedWordIn, refusals } from "./blocked-words.js";
import { avatarSchema, type Avatar } from "./avatars.js";
import { publicAccountByNameKey, setAvatar, setProfileDescription, type Account } from "./db/accounts.js";
import type { Database } from "./db/database.js";
import { libraryGamesBy } from "./db/games.js";
import { uploadedEntry, type LibraryEntry } from "./library.js";
import { accountToItself, displayNameKey } from "./sign-in.js";

/** The most a Profile's description may be, in characters. */
export const PROFILE_DESCRIPTION_MAX = 300;

/** A Creator's Profile, as anyone is told it. */
export interface Profile {
  /** The Creator's display name, as they wrote it: the end of the Profile's address, /profile/<name>. */
  readonly name: string;
  readonly description: string;
  /** Their Avatar's seven choices (avatars.ts): the page draws it. */
  readonly avatar: Avatar;
  /** Their published Games, newest first. */
  readonly games: readonly LibraryEntry[];
}

export interface ProfileOptions {
  readonly database: Database;
  readonly signedIn: (request: Request, response: Response) => Account | undefined;
}

export function profileRoutes(options: ProfileOptions): Router {
  const { database } = options;
  const router = Router();

  router.get("/api/profiles/:name", (request, response) => {
    const account = publicAccountByNameKey(database, displayNameKey(String(request.params["name"])));
    if (account === undefined) {
      response.setHeader("Cache-Control", "no-store");
      return void response.status(404).json({ error: "There's no such Profile." });
    }
    // Asked again every time: a name, a description or which Games are published can change at any moment.
    response.setHeader("Cache-Control", "no-cache");
    const profile: Profile = { name: account.name, description: account.description, avatar: account.avatar, games: libraryGamesBy(database, account.id).map(uploadedEntry) };
    response.json(profile);
  });

  // Under /api/me, so no cache keeps the answer (sign-in.ts).
  router.post("/api/me/description", (request, response) => {
    const account = options.signedIn(request, response);
    if (account === undefined) return void response.status(401).json({ error: "Sign in first." });
    const body = z.object({ description: z.string() }).safeParse(request.body);
    if (!body.success) return void response.status(400).json({ error: "Send a description." });
    const description = body.data.description.trim();
    if ([...description].length > PROFILE_DESCRIPTION_MAX) return void response.status(400).json({ error: `A Profile's description may be at most ${PROFILE_DESCRIPTION_MAX} characters.` });
    const blocked = blockedWordIn(description);
    if (blocked !== undefined) return void response.status(400).json({ error: refusals.profileDescription(blocked) });
    setProfileDescription(database, account.id, description);
    response.json({ account: accountToItself({ ...account, description }) });
  });

  // An Avatar is seven choices and nothing else: each is checked against its range (avatars.ts),
  // and a body with anything more, or anything missing, is refused whole. No picture ever comes in.
  router.post("/api/me/avatar", (request, response) => {
    const account = options.signedIn(request, response);
    if (account === undefined) return void response.status(401).json({ error: "Sign in first." });
    const body = z.object({ avatar: avatarSchema }).safeParse(request.body);
    if (!body.success) return void response.status(400).json({ error: "That isn't an Avatar the site can draw. Choose each part from the ones shown." });
    setAvatar(database, account.id, body.data.avatar);
    response.json({ account: accountToItself({ ...account, avatar: body.data.avatar }) });
  });

  return router;
}
