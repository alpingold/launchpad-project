-- The baseline: every table the site has, as it is. It replaced the eleven files that grew the
-- tables one feature at a time (2026-12-02), and makes exactly the tables they made. A database
-- from before it can't be brought up to date, and the server refuses to open one (database.ts).
--
-- Times are whole seconds since 1970, in UTC. Ids are random text, never a counter. Every table is
-- STRICT: a column holds only the type it names.
--
-- This file has shipped once it has been pushed: from then on, never edit it. A change is a new
-- file, 0002 and up.

-- An account: someone who signed in with their email address.
CREATE TABLE accounts (
  id TEXT NOT NULL PRIMARY KEY,
  -- Trimmed and in lower case, so one address can't make two accounts.
  email TEXT NOT NULL UNIQUE CHECK (email = lower(trim(email))),
  -- What other people see. None until the account picks one.
  display_name TEXT,
  -- The display name folded to lower case, which is what must be unique: "Ada" and "ada" can't
  -- both exist. SQLite's own NOCASE folds only A to Z, so the server folds it and stores it here.
  display_name_key TEXT UNIQUE,
  admin INTEGER NOT NULL DEFAULT 0 CHECK (admin IN (0, 1)),
  created_at INTEGER NOT NULL,
  -- What its Profile says about it: public, plain text, empty until they write one.
  description TEXT NOT NULL DEFAULT '',
  -- Its Avatar: seven choices, not a picture. Which head, eyes, mouth, brows and nose, and which
  -- face and background colour, each counted from 0, in that order, joined by "-": "2-1-0-3-1-5-2".
  -- The server picks them at random for a new account and checks each against its range
  -- (server/src/avatars.ts); the site draws the shapes.
  avatar TEXT NOT NULL DEFAULT '0-0-0-0-0-0-0',
  CHECK ((display_name IS NULL) = (display_name_key IS NULL))
) STRICT;

-- The links emailed to sign someone in. A token is never stored, only its SHA-256 hash, so a copy
-- of this file can't sign anyone in.
CREATE TABLE sign_in_links (
  token_hash TEXT NOT NULL PRIMARY KEY,
  email TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  -- Set when the link signs someone in. A link works once.
  used_at INTEGER
) STRICT;

CREATE INDEX sign_in_links_by_expiry ON sign_in_links (expires_at);

-- A signed-in browser. Its token is stored as a hash too.
CREATE TABLE sessions (
  token_hash TEXT NOT NULL PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  -- 90 days after it was last seen: each use moves it on.
  expires_at INTEGER NOT NULL
) STRICT;

CREATE INDEX sessions_by_account ON sessions (account_id);
CREATE INDEX sessions_by_expiry ON sessions (expires_at);

-- A Game a Creator made. (The Official games are files in the release, with no row here.)
CREATE TABLE games (
  id TEXT NOT NULL PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES accounts (id),
  -- The one thing the Creator types. The title, Player count and Look are the published Version's
  -- `about`, read from its code.
  description TEXT NOT NULL DEFAULT '',
  -- The Version people can play, or none. It must be one of this Game's own Versions (the key
  -- below); that it is `ready` is the server's rule.
  published_version_id TEXT,
  created_at INTEGER NOT NULL,
  -- When an admin took the Game down; NULL while nobody has. While it is set the Game can't be
  -- published: the Creator can't undo a takedown by publishing again. Only an admin clears it.
  taken_down_at INTEGER,
  FOREIGN KEY (published_version_id, id) REFERENCES versions (id, game_id)
) STRICT;

CREATE INDEX games_by_owner ON games (owner_id);

-- A Version: one copy of a Game's code, and what the Playtest made of it.
CREATE TABLE versions (
  id TEXT NOT NULL PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games (id),
  -- 1, 2, 3... within its Game.
  number INTEGER NOT NULL CHECK (number >= 1),
  -- How it was made: an upload, or one of the AI's ways. The server's row schema checks the value,
  -- not the table: SQLite can't widen a CHECK without rebuilding the table.
  made_by TEXT NOT NULL,
  source TEXT NOT NULL,
  -- checking, then ready or failed, and never changed after that (the trigger below).
  state TEXT NOT NULL CHECK (state IN ('checking', 'ready', 'failed')),
  -- Every problem the Playtest found, as a JSON list. A failed Version always has them.
  problems TEXT CHECK (problems IS NULL OR json_valid(problems)),
  -- The built code a Room loads. Only a ready Version has one.
  bundle TEXT,
  -- The code's own `about` (title, Player count, Look), as JSON. A ready Version always has it.
  about TEXT CHECK (about IS NULL OR json_valid(about)),
  -- 'v1'. Checked by the server's row schema, like made_by, so a v2 needs no table rebuild.
  sdk_version TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  -- When the Playtest finished with it.
  checked_at INTEGER,
  UNIQUE (game_id, number),
  -- What the games table's key above points at.
  UNIQUE (id, game_id),
  CHECK ((state = 'ready') = (bundle IS NOT NULL)),
  CHECK (state <> 'ready' OR about IS NOT NULL),
  CHECK (state <> 'failed' OR problems IS NOT NULL),
  CHECK ((state = 'checking') = (checked_at IS NULL))
) STRICT;

-- A Version's verdict is final: one that is ready or failed never changes state again.
CREATE TRIGGER versions_verdict_is_final
BEFORE UPDATE OF state ON versions
WHEN OLD.state <> 'checking' AND NEW.state <> OLD.state
BEGIN
  SELECT RAISE(ABORT, 'a Version that is ready or failed never changes state');
END;

-- Counted plays: how many times each Game has been played to its end, as one number. No time, no
-- Room and no person is kept. `subject` is a Game's id, or `official:<name>` for an Official game,
-- which has no row in `games` (so there is no key to `games` here). The rules for what counts are
-- in server/src/plays.ts.
CREATE TABLE plays (
  subject TEXT NOT NULL PRIMARY KEY,
  count INTEGER NOT NULL CHECK (count >= 1)
) STRICT;

-- Votes: one row says "this account is for this Game". Giving a Vote adds the row and taking it
-- back deletes it, so a Game's Votes are a count of rows. `subject` is as in `plays`. The primary
-- key is the pair, so an account can't have two Votes for one Game. Who may Vote is in
-- server/src/votes.ts.
CREATE TABLE votes (
  account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  subject TEXT NOT NULL,
  PRIMARY KEY (account_id, subject)
) STRICT;

-- Counting a Game's Votes.
CREATE INDEX votes_by_subject ON votes (subject);

-- Creators' GenAI Studio keys, one per account. The key itself is never stored, only encrypted
-- with AES-256-GCM under a secret kept in a file on the server (KEY_SECRET_FILE), outside this
-- database and its backups, so a copy of this file can't reveal a key. The encryption is bound to
-- the account's id: a row moved to another account won't decrypt.
CREATE TABLE genai_keys (
  account_id TEXT NOT NULL PRIMARY KEY REFERENCES accounts (id) ON DELETE CASCADE,
  -- The encrypted key, the nonce it was encrypted with (new and random each time), and GCM's tag,
  -- which makes any change to the other two fail to decrypt.
  ciphertext BLOB NOT NULL,
  nonce BLOB NOT NULL CHECK (length(nonce) = 12),
  tag BLOB NOT NULL CHECK (length(tag) = 16),
  -- The key's last 4 characters: all a page ever shows of it.
  last4 TEXT NOT NULL CHECK (length(last4) <= 4),
  saved_at INTEGER NOT NULL
) STRICT;

-- Generations and Revisions: a Generation turns a Creator's idea into a Game; a Revision changes
-- one. The rows are the truth: a restart finds each one where it was and carries on from the start
-- of that stage.
CREATE TABLE generations (
  id TEXT NOT NULL PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts (id),
  kind TEXT NOT NULL CHECK (kind IN ('generation', 'revision')),
  -- The Game: none for a Generation until its Build passes; a Revision's from the start.
  game_id TEXT REFERENCES games (id),
  -- A Revision's: the Version of the Game it changes.
  base_version_id TEXT REFERENCES versions (id),
  -- The Creator's idea (a Generation) or request (a Revision), as they wrote it.
  idea TEXT NOT NULL,
  -- concept (the AI drafts) -> review (the Creator approves) -> build -> playtest -> build... or
  -- ready; from any of them, failed or cancelled, which are final (the trigger below).
  state TEXT NOT NULL CHECK (state IN ('concept', 'review', 'build', 'playtest', 'ready', 'failed', 'cancelled')),
  -- The Concept, as JSON: the AI's draft, then what the Creator approved.
  concept TEXT CHECK (concept IS NULL OR json_valid(concept)),
  -- What the Creator asked to change when they sent a Concept back for a new draft, until it is drafted.
  note TEXT,
  -- The latest file the AI wrote, and where the Build stands: which Build, and type fixes in it.
  code TEXT,
  builds INTEGER NOT NULL DEFAULT 0 CHECK (builds >= 0),
  type_fixes INTEGER NOT NULL DEFAULT 0 CHECK (type_fixes >= 0),
  -- How many times it has asked the model, against its one budget (the server calls these asks).
  -- Written before each ask is made.
  model_calls INTEGER NOT NULL DEFAULT 0 CHECK (model_calls >= 0),
  -- The Version it made, once ready.
  version_id TEXT REFERENCES versions (id),
  -- Why it failed or was cancelled, for the Creator; or, while in review, why a new draft the
  -- Creator asked for didn't come.
  reason TEXT,
  -- While GenAI Studio is busy or down: why ('rateLimited' or 'unavailable') and until when it waits.
  waiting_why TEXT CHECK (waiting_why IS NULL OR waiting_why IN ('rateLimited', 'unavailable')),
  waiting_until INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  -- No longer read or written (ADR 0008, amended 2026-12-01): from when busy answers were given
  -- back and some failures didn't count toward the account's day. Kept, at their defaults, so that
  -- this file makes exactly the tables the files before it made.
  busy_retries INTEGER NOT NULL DEFAULT 0 CHECK (busy_retries >= 0),
  counted INTEGER NOT NULL DEFAULT 1 CHECK (counted IN (0, 1) AND (counted = 1 OR state = 'failed')),
  CHECK ((state = 'ready') = (version_id IS NOT NULL)),
  CHECK (state NOT IN ('failed', 'cancelled') OR reason IS NOT NULL),
  CHECK (kind = 'generation' OR (game_id IS NOT NULL AND base_version_id IS NOT NULL)),
  CHECK ((waiting_why IS NULL) = (waiting_until IS NULL))
) STRICT;

CREATE INDEX generations_by_account ON generations (account_id, created_at);
CREATE INDEX generations_by_state ON generations (state);
-- The Generation or Revision that made a Version: the Concept a Revision of it is held to.
CREATE INDEX generations_by_version ON generations (version_id);

-- Ready, failed and cancelled are final.
CREATE TRIGGER generations_end_is_final
BEFORE UPDATE OF state ON generations
WHEN OLD.state IN ('ready', 'failed', 'cancelled') AND NEW.state <> OLD.state
BEGIN
  SELECT RAISE(ABORT, 'a Generation that is ready, failed or cancelled never changes state');
END;

-- Every step a Generation or Revision took.
CREATE TABLE generation_steps (
  generation_id TEXT NOT NULL REFERENCES generations (id) ON DELETE CASCADE,
  -- 1, 2, 3... within its Generation.
  number INTEGER NOT NULL CHECK (number >= 1),
  -- What it was: drafting a Concept, a Build, a type fix (each asks the model), or a Playtest.
  kind TEXT NOT NULL CHECK (kind IN ('concept', 'build', 'typeFix', 'playtest')),
  began_at INTEGER NOT NULL,
  -- Written when it ends. A step with none was cut short by a restart.
  ended_at INTEGER,
  -- How it came out: passed, problems, noCode, invalid, modelFailed, checkFailed, interrupted...
  outcome TEXT,
  -- Every problem found, as a JSON list.
  problems TEXT CHECK (problems IS NULL OR json_valid(problems)),
  PRIMARY KEY (generation_id, number),
  CHECK ((ended_at IS NULL) = (outcome IS NULL))
) STRICT;
