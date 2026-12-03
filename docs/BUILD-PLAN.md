# Build plan

What is left to build, in order, as of 2026-12-02. It assumes you have read nothing else. The steps
that built the live site (the old steps 0 to 36) are finished and are in this file's git history.

## Read these first, in this order

1. `docs/SPEC.md`: what the site is and every decision in force. It is the single truth.
2. `GLOSSARY.md`: the words. Use them exactly (Room, Screen, Seat, Controller, Match, View, Part,
   Action, Step, Engine, Game frame...) in code, tests, comments and commit messages, and avoid the
   words listed under each "_Avoid_".
3. `docs/adr/0003` to `0008`: why Games are typed functions in a worker, why the Screen is the
   referee, why the database is plain SQL, and how the AI pipeline runs.
4. The contract files: `sdk/src/v1/game.ts` (the shape of a Game), `sdk/src/v1/kit.ts` (every Part
   a View can hold) and `protocol/src/messages.ts` (every message between the Screen, the server
   and the phones).

## Rules

- **The contract may change until the play-test night (Step 14).** No Game made so far has to keep
  working. A change to what a Game author or a message looks like still needs the owner's yes
  first, and fixes the Official games in the same commit.
- **Dependencies** need the owner's yes. Approved: `zod`, `ws`, `express` (5), their `@types`,
  `@playwright/test`, `@aws-sdk/client-sesv2`, `typescript` and `vite` in `playtest`, `diff` in
  `client`. Installed versions must be at least two weeks old. `sdk` keeps zero dependencies. No
  tools that aren't dependencies are run through `npx`.
- **Commits.** One commit per finished step or part of a step, on branch `rewrite`, in the style
  of `git log` (a sentence saying what is now true). Never force-push or rebase. Never commit
  `.claude/`, `CLAUDE.md`, `.scratch/` or `docs/agents/`.
- **A push is a deploy.** A push to `rewrite` that passes CI goes live, and until Step 2 is live
  the restart closes every open Room. So never push: say what is ready, and the owner decides.
  After a push, read `/opt/boilergames/current/RELEASE` and the `boilergames-release` journal on the
  server: a green CI only means the release was built.
- **One migration per feature**, not per column. (Step 14 squashed the first eleven into
  `0001-baseline.sql`.)
- **A migration has shipped once it has been pushed.** From then on it is never edited: a change is
  a new file, and its hash is added to `SHIPPED` in `server/src/db/database.test.ts`.
- **Done means checked.** A step is finished when `npm run typecheck`, `npm run build` and
  `npm test` pass from the root and its "Done when" list holds. Say plainly what you could not check.
- **Tests check behaviour, not insides.** A test should survive a rewrite of the module that keeps
  what it does.
- **A finding is a claim until a test shows it.** Steps 1 to 4 come from a review that read the
  code and ran nothing. For each bug, write the failing test first; if it won't fail, say so and
  leave the code alone.
- **AWS, the live server, live model calls.** None on your own. Each needs the owner present and
  their yes each time. The live server is never attacked: attack tests run on a throwaway server.
- **No example Game is ever shown to the model.** Generation is fixed through rules and wording.
- **Explain as you go.** The owner is a first-year student who defends this design to a mentor.
  Comments say why, in plain words. Report what you built, what you decided, what you couldn't check.

## Where things stand

Branch `rewrite` is what is live; branch `finish` holds everything built since, and nothing on it
is live until the owner pushes it. Node 24, six npm workspace packages and the browser tests:

| Folder     | Holds                                                               |
| ---------- | ------------------------------------------------------------------- |
| `sdk`      | The Game contract, the Kit, the Engine, the checkers, the simulator |
| `protocol` | The room messages and their Zod schemas                             |
| `server`   | The one server process: Rooms, the site's HTTP, the game domain, the database, the AI pipeline |
| `client`   | The site's pages (React, Vite), the Kit renderer, the Game frame    |
| `games`    | The three Official games and their build                            |
| `playtest` | The Playtest, its walled runner, and how a Game's bundle is made    |
| `e2e`      | Playwright tests: the walls, the frame, the real site               |
| `deploy`   | The server's setup, service and release scripts (not a package)     |

Live at boilergames.party (the Game frame on boilergames-play.party), release `f121871`, with the
AI maker switched off, on a database started again from the one baseline file on 2026-12-02. The
Playtest's wall held against 39 attacks, last run 2026-12-02 on a throwaway server, once its runner
was given an empty `/run`; that line is live.

On `finish`, as of 2026-12-02: Steps 1 to 5 are done, and so is the agent's work in Steps 8 to 13
(the design, the restyle, Votes, Profiles and Avatars, a Game's page in its own Look, deleting an
account and reporting a problem), with the fixes from a code review of those steps. What waits on
the owner:

- Step 6's second half: done once. Three runs with `qwen3.8:27b` on 2026-12-02 stopped early, the
  model not answering (GenAI Studio's own page showed the same). The fourth, with `gpt-oss:120b`
  on 2026-12-03, ran in full: 9 of 12 passed, 51 minutes, 67 asks, no failed calls. The three
  failures ask Players to type a number, which the Playtest's simulated Players then never did
  (they now do, a third of the time). `qwen3.8:27b` is answering again and stays the model. Then
  Step 7 (turning the AI maker on).
- Step 9's last line: looking at each page on their own phone.
- Step 14: the play-test night (the database was started again from the baseline on
  2026-12-02, and the owner is an Admin again).

Left for an agent: Step 15, the tour and the last tidying.

Packages import each other's TypeScript source through the
`@boilergames/source` export condition, so nothing needs building before a type check or a unit
test; the browser tests start the real server, so run `npm run build` first. During development
run the browser tests in Chromium only: `npm run test:e2e -- --project=chromium`.

---

# Part 1: what the review found

## Step 1: the bugs people would hit

- **The phone's wake lock** (`client/src/play/phone-seat.ts:155-168`). The browser releases the
  lock when the page is hidden, but the field stays set, so it is never asked for again. Clear it
  on the lock's `release` event and ask again when the page becomes visible. Story 12.
- **A timer change that doesn't reach a phone** (`client/src/screen/screen-room.ts:308-320`,
  `server/src/rooms.ts:419-436`). The Screen sends only Views that changed, and the timer travels
  inside a `view` message. When the deadline changes, send every phone its latest View.
- **"Opening a Room…" for ever** (`screen-room.ts:96-111`). If `/api/config` or `/api/games` fails,
  nothing tells the Host. Catch it, say what happened, offer to try again. Also give
  `ScreenPage.tsx:14-20`'s effect a cleanup, so development's double run doesn't open two Rooms.
- **The last round's result** in Sum It Up (`games/src/sum-it-up/index.ts:88`) and Allotments
  (`games/src/allotments/index.ts:88`): show it like any other round's, then end from `onTimer`.
- **The simulator's latecomer run** (`sdk/src/v1/simulate.ts:236`, against the comment at
  `:107-108`). The run with joiners is meant to match the measured run until the first joiner
  arrives, but the two draw different numbers of random values from the first event. Draw the
  value before the `&&`. Fix the comment at `:154` too (joins are handled first).

**Done when:** each has a test that failed before and passes now; the Official games still pass
their Playtests.

## Step 2: limits that hold, and deploys that wait

- **IPv6 by /64** (`server/src/index.ts:95-99`, `forwardedAddress`).
- **A visitor's share of sign-in emails** (`server/src/sign-in.ts:43-48`): a daily cap per visitor
  well under the site's 300.
- **An Action's size** (`server/src/rooms.ts:499`): measured as a View is, refused over 64 KB.
- **A release waits for an empty site.** `deploy/boilergames-release.timer` still checks every
  minute, but the installer asks the site whether any Room is open (an endpoint only the server
  itself can reach) and installs only if none is, or if it is past 10:00 UTC and the release has
  been waiting. `boilergames-install-release <id>` by hand installs at once, as now. Story 45.
- **Housekeeping:** upgrade `ws` and delete the `autoPong: false` workaround its comment says the
  upgrade fixes; remove the `router` and `encodeurl` overrides if they are no longer needed; add an
  HSTS header for the site in `deploy/Caddyfile`.

**What must stay true:** the limits stay named constants with their reason beside them; a release
that fails its check is still rolled back; the installer never waits past 10:00 UTC.

**Done when:** tests for each limit; the installer's wait is tested with a fake answer from the
site; the README's "How the site is deployed" says how a release now arrives.

## Step 3: the AI pipeline, before it meets the real model

One budget, fewer numbers (`server/src/generations/`):

- **Count asks, not calls** (`pipeline.ts:584-640`, `db/generations.ts` `endBusyStep`). 16 asks per
  Generation; a quick failure is tried again inside its ask. This removes the busy give-back,
  `MAX_BUSY_RETRIES`, `ASK_LIMIT_MS` and the second timer in `#call` (`:646-663`).
- **Every start counts** (`pipeline.ts:536`, `:629-635`): remove `counted`. `GENERATIONS_PER_DAY`
  becomes 8.
- **No review expiry:** remove `#sweep`, `SWEEP_MS`, `REVIEW_EXPIRES_MS`, `reviewsWaitingSince`.
- **Checks made once:** one-per-account (`hasWorking` already guarantees it; drop `#next`'s busy
  set), the Games and Versions caps (drop the middle check at `:513-520`), `cantCarryOn` and the
  nested try/catch in `#resume` where `#build` and `#work` already fail such rows.
- **Hooks only tests use:** `onStep`, `BuildStep`, `lastFile`/`builds`/`typeFixes` on
  `BuildResult`, `onAttempt`. Rewrite the tests that watched insides through them.

Wording and outcomes, so the first live run isn't spent on avoidable failures:

- Both prompts say: every phase happens in every Match, Players act at random, and the Match must
  end whatever they do (`concept.ts:184`, `build.ts`). A phase that only sometimes happens can
  never pass the Playtest.
- An answer cut off for length is its own outcome, not "no code block" (`model.ts:153-164`: read
  `finish_reason`, and log `usage` so the first live call shows how much room there is).
- Unknown fields in a Concept are dropped, not refused (`concept.ts:80-83`).
- A problem quotes the offending line's text, since the model is shown no line numbers
  (`build.ts:123-133`).
- A type check that runs out of time is the Game's problem, not the site's
  (`playtest/src/types.ts:175`); and the client's timeout (`client.ts:45`) and the unit's agree on
  who gives up first.
- Small: `NO_CODE` compared by value (`build.ts:266`); a redraft sends one `user` message, not two
  (`concept.ts:207`); the eval matches codes, not reason strings (`eval.ts:140`).

**What must stay true:** no live model call; the maker still ships off; a key is never logged or
sent back; Uploads' Playtests are unchanged; a restart still carries each Generation on.

**Done when:** `numbers.ts` holds every number that is left, each with its reason; the spec's
"Making Games" matches it; ADR 0008's amendment is true of the code.

## Step 4: the tidy-up

Each is the same idea built twice, or code nothing reaches. None changes what the site does.

- **Server:** `rooms.ts`'s own sliding window (`:192-195`, `:277-293`) becomes two `WindowLimit`s;
  `WindowLimit` sweeps itself inside `record()`, removing the timers in `sign-in.ts:164`,
  `plays.ts:50` and `generations/key-routes.ts:49`; `/api/games` and `/api/library` become one
  list (the Lobby reads the Library's); the eight Game routes share one opening
  (`games.ts`, `creator()` plus `ownGame()`); `seats.find` with `sameToken` replaces the
  compare-every-Seat loop (`rooms.ts:387-390`); the small leftovers (the double try/catch around
  counting plays, `checkedHash` in `frame-origin.ts`, the unused re-exports in `index.ts`, the
  second `foreign_keys`).
- **Client:** one `Notice` component for the error line written 16 times; one `useSiteConfig()`
  hook for the four pages that fetch the config by hand; limits (`16`, the idea's and note's
  lengths) read from the protocol or `/api/config`, not copied; dead fallbacks in `screen-room.ts`
  (`:245`, `:299`, `:303`); `Changes` and `DiffLine` moved out of `MyGamePage`.
- **SDK:** one "is this plain data?" walker for `validate.ts:265` and `engine.ts:491`; a simpler
  `plainCopy` (`engine.ts:459-488`); the rename branch in `setPlayers` (`engine.ts:208-214`), which
  nothing can reach; `SDK_VERSION` used where the server writes `'v1'`; `MAX_SEATS` and
  `MAX_PLAYERS` tied by one assertion; the stale comments (`validate.ts:5`, `:52-53`, `:254`); the
  unused `Json` export; `vite` in `games/package.json`.

- **Comments:** about 50 comments in the code name the old plan's steps and milestones ("BUILD-PLAN
  Step 23", "milestone 4"). Say the thing itself instead, or point at the spec.

Left alone on purpose: the checker's `CheckResult` type, `GameFrame`'s promises, sharing API
types between server and client, and how account removal overwrites what it deletes.

**Done when:** all tests pass with no test weakened; the line count went down.

## Step 5: half the browser tests

About 318 runs become about 170: the saved-profile projects run only `walls`, `frame` and
`accounts`; `creator`, `generation`, `key`, `library`, `make` and `privacy` run in Chromium only;
the "Official game plays through the frame" loop (`e2e/frame.spec.ts:161`) goes, since
`site.spec.ts` plays the same bundles through the real frame. The wall attacks keep all three
browsers and both profiles.

**Done when:** CI is green and its browser jobs' times are in the README.

---

# Part 2: the AI maker

## Step 6: one more attack and the live eval, with the owner

On a throwaway server, with the owner's yes and an `aws login`:

- **Done, 2026-12-02:** seven attacks on the local sockets under `/run` (the system bus,
  journald, snapd, systemd-resolved), which the Playtest's unit could see and
  `RestrictAddressFamilies=AF_UNIX` allows. All seven got through on the first run: a Game reached
  the system bus, wrote forged lines into the journal, queried snapd, and had the resolver look a
  name up on the real network. `TemporaryFileSystem=/run:ro` in
  `deploy/boilergames-playtest@.service` hides `/run`; with it all 39 attacks were contained in 4
  runs out of 4 and a normal Playtest still passed. Still to do: get that line onto the live
  server (a push, then `deploy/setup-server.sh` there).
- **Still to do:** on a throwaway server, the eval set with `--live`, the owner typing their key with `read -rs`.
  The eval runs what the model writes with no wall, which is why it runs here and never on the
  live server.

**Done when:** every attack is contained in 4 runs out of 4; the eval's numbers (passed, Builds,
time) are written into the README; the server and anything made for it are gone, checked by
listing instances, volumes, addresses and buckets.

## Step 7: turn the AI maker on, with the owner

- The owner reads the eval's numbers against the spec's "Making Games" and changes what they want.
  Then ADR 0008 is marked accepted.
- On the live server: run `deploy/setup-server.sh` first (only it installs the Playtest's service
  file with the line that hides the key secret), make the key secret readable by the site's user
  only, add `KEY_SECRET_FILE`, `GENAI_BASE_URL` and `GENAI_MODEL` to the settings, restart.
- The owner saves their key on the site's key page and makes one Game from an idea.

**Done when:** `/api/config` says `aiMaker: true`, the owner's Game is in their list and plays in
a Room, and the privacy page says what is sent to the AI.

---

# Part 3: how it looks

## Step 8: the design

- **Three directions.** Three fresh designer agents, one direction each, each choosing its own
  style from what the site is. Each draws the same three pages: the home page, the Screen's Lobby,
  and a phone during a Match. The owner picks one.
- **Then every page** in that direction, and the Avatar's shapes: about 6 heads, 6 pairs of eyes,
  6 mouths, 4 brows, 4 noses, 8 face colours and 8 background colours.
- **The brief** is the spec's Problem and Solution, the glossary, and a list of each page with what
  it must show. Nothing visual: a designer may not read `client/`, `e2e/`, the README,
  `../practice-old` or any earlier mockup. Two constraints: a Game's own Look takes over during a
  Match and on that Game's page, so the site's style frames it and doesn't fight it; and the phone
  pages work one-handed on a small screen.
- Anything a mockup shows that the spec doesn't have is called out to the owner, not built.

**Done when:** the owner has approved a mockup of every page and the Avatar shapes.

## Step 9: the restyle (`client`)

The site's pages take the approved design. No page gains or loses a feature, except those the
owner kept from the directions and the mockups (SPEC, "Design"): a colour for each Player, Games
on the home page, and the short list of small ones. What that note says was dropped is left out
even where a mockup draws it.

- First the footing the review found missing: colours and sizes as CSS variables (one blue is
  written in 9 places), and one page shell (header, back link, footer) used by every page.
- The Kit's own styles (`kit.css`) are under contract with Games: the Playtest checks a Look's
  colour pairs and the tests pin text sizes on the Stage. Change them only with those checks.
- The browser tests find things by about 80 class names. Keep the names, or change the tests in
  the same commit.
- While here: label tappable Picture shapes and the pen buttons for screen readers
  (`client/src/kit/parts.tsx:126-156`, `:259`).

**Done when:** every page matches its mockup on a phone and a laptop, the browser tests pass, and
the owner has looked at each page on their own phone.

---

# Part 4: the Library's people

## Step 10: Votes, and the Library's order (`server`, `client`)

A new migration: one table of (account, Game), unique. Give and take back, signed in, never one's
own Game. The Library's list carries each Game's count and opens sorted by it, ties by Counted
plays; the Lobby uses the same list. A Game's page shows the count and the button.

**Done when:** tests for each rule; removing an account removes its Votes, proved the way the
other tables are; the privacy page mentions Votes.

## Step 11: Profiles and Avatars (`server`, `client`)

A migration adds an account's description and its Avatar's choices. A new account gets random
choices; an account made before this gets them when the migration runs or when first read. One
component draws an Avatar from its choices at any size. The Profile page shows name, Avatar,
description and published Games; the account's own page edits the description (blocked words
apply) and the Avatar. A Creator's name on a Game's page and in the Library carries their Avatar
and links to the Profile.

**Done when:** an Avatar's choices are checked on the way in (each within its range); a Profile
shows nothing private (no email); tests for the blocked words; the privacy page says what a
Profile shows.

## Step 12: a Game's page in its own Look (`client`)

The Game's page fills its Look the way a Match does (`sdk/src/v1/look.ts`) and wears it. The
site's own header and footer stay in the site's style.

## Step 13: leaving, and reporting (`server`, `client`)

- **Delete my account:** a button on the account's page, behind a typed confirmation, that runs
  `server/src/db/remove-account.ts` and signs the browser out. Story 22.
- **Report a problem:** a `mailto:` link to hello@boilergames.party on every Game's page (its
  subject naming the Game) and in the footer. Story 39.
- The privacy page and the README say both.

**Done when:** the deletion is tested through the route with the same proof the command has.

---

# Part 5: finishing

## Step 14: the play-test night

One evening, one real group, real phones, on the live site: the Official games and at least one
AI-made Game. Before it: check last night's backup is in the bucket, and that nothing is waiting
to deploy. Write down what broke, what was confusing, and which timers and Player counts felt
wrong; fix what can be fixed. From this night SDK v1 is frozen.

**One migration file, before the night.** Done in the code: `server/migrations/` holds one
`0001-baseline.sql` that creates the tables as they finally are (the same tables the eleven files
before it made: the two schemas were compared), and `SHIPPED` in
`server/src/db/database.test.ts` pins that one file's hash. A release with the baseline refuses to
start on the old database and changes nothing in it.

Still to do, with the owner present: the live database is wiped. It starts fresh from the
baseline, so every account, uploaded Game and count of plays so far is gone, and the owner signs in
again and is made an Admin again. The local copies the server kept before earlier migrations go
too. The steps, in order, are in the README, "Starting again from an empty database": the old
database goes before the release is installed, not after. From then on the rule is the old one: a
shipped file is never edited, and a change is a new file.

## Step 15: the tour, and the last tidying

- The architecture tour: a page that walks through how the whole site works, part by part, for
  the owner to learn from and show. A draft of the live parts exists from 2026-12-01; bring it up
  to what was finally built.
- The README's screenshots show the site as it is; then the "Under reconstruction" notice on the
  home page goes.
- The spec loses its *(to build)* marks and its "Where it stands" list.
