-- Avatars (docs/SPEC.md, "The Library and its people"): an account's face on the site is seven
-- choices, not a picture: which head, eyes, mouth, brows and nose, and which face and background
-- colour. One column holds the seven numbers, each counted from 0, in that order, joined by "-":
-- "2-1-0-3-1-5-2". The site draws the shapes (client/src/avatar/). Nothing is uploaded, so there
-- is nothing here to review or to scan.
--
-- The server checks each number against its range on the way in (server/src/avatars.ts), and is
-- the only thing that writes the column.
--
-- This file has shipped once it has been pushed: from then on, never edit it. A change is a new file.

ALTER TABLE accounts ADD COLUMN avatar TEXT NOT NULL DEFAULT '0-0-0-0-0-0-0';

-- Accounts made before this get a random Avatar now, so no page has a blank one: random() is asked
-- again for every row and every part. "& 0x7fffffff" keeps the number from being negative. The
-- counts are the ones the site had when this was written: 6 heads, eyes and mouths, 4 brows and
-- noses, 8 of each colour.
-- (A new account's is chosen by the server when the account is made: db/accounts.ts, createAccount.)
UPDATE accounts SET avatar = printf('%d-%d-%d-%d-%d-%d-%d',
  (random() & 0x7fffffff) % 6,
  (random() & 0x7fffffff) % 6,
  (random() & 0x7fffffff) % 6,
  (random() & 0x7fffffff) % 4,
  (random() & 0x7fffffff) % 4,
  (random() & 0x7fffffff) % 8,
  (random() & 0x7fffffff) % 8);
