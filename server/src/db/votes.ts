/**
 * The queries about Votes: one row per account and Game. With database.ts (and the Library's list
 * in games.ts, which counts them), the only file with SQL about them. Who may Vote is decided in
 * votes.ts, not here.
 */
import { z } from "zod";
import type { Database } from "./database.js";
import { one } from "./rows.js";

/** What a Vote is for: a Game's id, or an Official game's name, which has no row in `games`. */
export type VoteSubject = { readonly gameId: string } | { readonly official: string };

/** The text the table keeps for a subject (the same as a count of plays keeps: plays.ts). */
function subjectText(subject: VoteSubject): string {
  return "official" in subject ? `official:${subject.official}` : subject.gameId;
}

/** The account's Vote for the subject. Given already, nothing changes: the table holds one row per pair. */
export function giveVote(db: Database, accountId: string, subject: VoteSubject): void {
  db.prepare("INSERT INTO votes (account_id, subject) VALUES (?, ?) ON CONFLICT DO NOTHING").run(accountId, subjectText(subject));
}

/** Takes the account's Vote for the subject back. Never given, nothing changes. */
export function takeBackVote(db: Database, accountId: string, subject: VoteSubject): void {
  db.prepare("DELETE FROM votes WHERE account_id = ? AND subject = ?").run(accountId, subjectText(subject));
}

export function hasVoted(db: Database, accountId: string, subject: VoteSubject): boolean {
  return db.prepare("SELECT 1 FROM votes WHERE account_id = ? AND subject = ?").get(accountId, subjectText(subject)) !== undefined;
}

/** How many Votes the subject has: 0 if none. */
export function votesOf(db: Database, subject: VoteSubject): number {
  return one(z.object({ n: z.number().int() }), db.prepare("SELECT count(*) AS n FROM votes WHERE subject = ?").get(subjectText(subject)))?.n ?? 0;
}
