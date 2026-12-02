-- Avatars (docs/SPEC.md, "The Library and its people"): an account's face on the site is seven
-- choices, not a picture: which head, eyes, mouth, brows and nose, and which face and background
-- colour. Each column is the number of one choice, counted from 0, and the site draws the shapes
-- (client/src/avatar/). Nothing is uploaded, so there is nothing here to review or to scan.
--
-- The CHECKs repeat the ranges the server checks on the way in (server/src/avatars.ts,
-- AVATAR_OPTIONS): 6 heads, eyes and mouths, 4 brows and noses, 8 of each colour. A number outside
-- them could not be drawn, so the database refuses one too.
--
-- This file has shipped once it has been pushed: from then on, never edit it. A change is a new file.

ALTER TABLE accounts ADD COLUMN avatar_head INTEGER NOT NULL DEFAULT 0 CHECK (avatar_head BETWEEN 0 AND 5);
ALTER TABLE accounts ADD COLUMN avatar_eyes INTEGER NOT NULL DEFAULT 0 CHECK (avatar_eyes BETWEEN 0 AND 5);
ALTER TABLE accounts ADD COLUMN avatar_mouth INTEGER NOT NULL DEFAULT 0 CHECK (avatar_mouth BETWEEN 0 AND 5);
ALTER TABLE accounts ADD COLUMN avatar_brows INTEGER NOT NULL DEFAULT 0 CHECK (avatar_brows BETWEEN 0 AND 3);
ALTER TABLE accounts ADD COLUMN avatar_nose INTEGER NOT NULL DEFAULT 0 CHECK (avatar_nose BETWEEN 0 AND 3);
ALTER TABLE accounts ADD COLUMN avatar_face INTEGER NOT NULL DEFAULT 0 CHECK (avatar_face BETWEEN 0 AND 7);
ALTER TABLE accounts ADD COLUMN avatar_background INTEGER NOT NULL DEFAULT 0 CHECK (avatar_background BETWEEN 0 AND 7);

-- Accounts made before this get a random Avatar now, so no page has a blank one: random() is asked
-- again for every row and every column. "& 0x7fffffff" keeps the number from being negative.
-- (A new account's is chosen by the server when the account is made: db/accounts.ts, createAccount.)
UPDATE accounts SET
  avatar_head = (random() & 0x7fffffff) % 6,
  avatar_eyes = (random() & 0x7fffffff) % 6,
  avatar_mouth = (random() & 0x7fffffff) % 6,
  avatar_brows = (random() & 0x7fffffff) % 4,
  avatar_nose = (random() & 0x7fffffff) % 4,
  avatar_face = (random() & 0x7fffffff) % 8,
  avatar_background = (random() & 0x7fffffff) % 8;
