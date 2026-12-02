-- Votes (BUILD-PLAN Step 10): one row says "this account is for this Game". Giving a Vote adds the
-- row and taking it back deletes it, so a Game's Votes are a count of rows that can't go below
-- zero. No time is kept: only who and which Game.
--
-- `subject` is a Game's id, or `official:<name>` for an Official game, which has no row in `games`
-- (so there is no key to `games` here), exactly as in `plays`. The primary key is the pair, so an
-- account can't have two Votes for one Game. The rules for who may Vote are in server/src/votes.ts.
--
-- This file only adds a table and an index, so the release before it still runs against a
-- database that has them.
-- This file has shipped once it has been pushed: never edit it. A change is a new file.

CREATE TABLE votes (
  account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  subject TEXT NOT NULL,
  PRIMARY KEY (account_id, subject)
) STRICT;

-- Counting a Game's Votes.
CREATE INDEX votes_by_subject ON votes (subject);
