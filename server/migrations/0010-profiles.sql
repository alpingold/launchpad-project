-- Profiles (docs/SPEC.md, "The Library and its people"): a Creator's public page shows their display
-- name, a short description they write and their published Games. The name and the Games are
-- already kept; this adds the description. It is public, plain text, and empty until they write one.
--
-- This file has shipped once it has been pushed: from then on, never edit it. A change is a new file.

ALTER TABLE accounts ADD COLUMN description TEXT NOT NULL DEFAULT '';
