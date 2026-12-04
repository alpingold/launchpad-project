# BoilerGames: the spec

What BoilerGames is when it is finished, and the decisions it rests on, as of 2026-12-01. Words in
bold are defined in [GLOSSARY.md](../GLOSSARY.md); lasting decisions are ADRs in
[docs/adr/](adr/); what is still to be built, in order, is [BUILD-PLAN.md](BUILD-PLAN.md).
Its sections follow the project's spec template. This file
is the single truth, kept short: when a decision changes, change it here rather than adding to a log.

## Problem Statement

A group in one room (a club meeting, a dorm, a party) wants to play something together on one
screen. Party-game kits cost money, need an app or a console, and only have the games someone else
chose to make. People with an idea for a game of their own can't make it without being a programmer
and building the networking, the phone controls and the hosting themselves.

## Solution

A website. A **Host** opens a **Room** on a **Screen** and gets a **Room Code**; everyone else joins
from their phone's browser with the code and a name. No app, and no account to play.

A **Game** is a small TypeScript module of plain functions over plain data, written against the
site's SDK. It runs walled off on the Screen with no network at all. It never draws anything: it
returns **Views** made of the site's own **Kit** of **Parts**, which the site draws on the Screen and
on each phone. Anyone with a Purdue email can make a Game by describing it to the site's AI, or
**Upload** one they wrote. Published Games go into the **Library**, where signed-in people **Vote**
for the ones they like.

## User Stories

**Playing**

1. As a Host, I want to open a Room and get a Room Code, so that my friends have one code to join.
2. As a Host, I want to pick a Game in the Lobby and start a Match, so that the Room can play several Games in one night.
3. As a Player, I want to join from my phone's browser with a Room Code and a name, so that I don't install anything or make an account.
4. As a Player, I want my Seat kept when my phone refreshes or sleeps, so that a dropped connection doesn't throw me out.
5. As a Host, I want the Room and the Match to survive a Screen reload, resuming where they were, so that an accidental refresh doesn't end the night.
6. As a latecomer, I want to join a Room during a Match and either play straight away (if the Game takes late joiners) or keep a Seat for the next Match, so that I'm never turned away.
7. As a Host, I want up to 16 Players in a Room, with each Game able to set a lower limit, so that big groups can play.
8. As a Host, I want to remove a Player, so that I can deal with a rude name or someone who wandered in.
9. As a Host, I want to stop a Match at any time, and to be told why a Match ended (finished, stopped, broken, too few Players), so that a bad Game never traps the Room.
10. As a Player, I want what's secret to me (my role, my word) shown only on my phone, so that the Screen, which everyone can see, never gives it away.
11. As a Player, I want Controllers that work well under a thumb (buttons, text boxes, a drawing pad, boards and cards I can tap, a timer), so that every Game is easy to play.
12. As a Player, I want my phone to stay awake and the site's own controls out of the way during a Match, so that the Game has the whole screen.
13. As a Host, I want to see the winner or the scores when a Match ends (or neither, for a Game that has none), and start another, so that we can play several rounds.
14. As a Host, I want Official games ready to play, so that the site is worth opening before anyone has made a Game.

**The Library**

15. As a visitor, I want a Library with search and player counts, sorted by most Votes unless I choose A–Z, newest or most played, so that I can find something for the group in front of me.
16. As a visitor, I want a page for each Game, drawn in that Game's own Look, with its description, player count, who made it and how ("AI-made" or "Uploaded"), its Votes and how often it was played, so that I know what I'm starting.
17. As a signed-in member, I want to give a Game my Vote and take it back (not for my own Game), so that good Games rise.
18. As a Creator, I want a Profile with my name, my Avatar, a description I write and my published Games, so that people can find what else I made.
19. As a member, I want to put my Avatar together from the site's shapes and colours (a head, eyes, a mouth, brows, a nose), starting from a random one, so that I have a face on the site without uploading a picture.

**Accounts**

20. As a visitor, I want to sign in by entering my Purdue email and clicking the link I'm sent, so that I never make or forget a password.
21. As a member, I want to stay signed in on my device until I sign out, or until 90 days pass without a visit, so that I don't sign in every visit.
22. As a member, I want one button that deletes my account and everything tied to it, my Games included, so that I can leave cleanly.

**Making a Game with the site's AI** *(built; switched off until BUILD-PLAN's "Turn the AI maker on")*

23. As a Creator, I want to save my own Purdue GenAI Studio key, stored encrypted and shown only as its last 4 characters, so that I can make Games without the site paying for the AI.
24. As a Creator, I want to describe an idea and get a Concept first, which I can read, edit or ask to redraft, so that no code is written for a Game I don't want.
25. As a Creator, I want the approved Concept built into a Game and Playtested to the end by simulated Players (fewest Players, most Players, Players dropping out, and Players arriving late), with failures sent back to Build automatically, so that what I get works.
26. As a Creator, I want to follow my Game on a Track that says whether it's waiting on the AI, on me, or failed, and why, so that I always know where it is.
27. As a Creator, I want to ask for a Revision in plain words, checked the same way, so that I can improve my Game without writing code.
28. As a Creator, I want every change to make a new Version, with a changed-lines view and the option to go back, so that a bad change never breaks the Game people play.
29. As a Creator, I want to play my Game with real phones before publishing it, so that I can judge it myself.
30. As a Creator, I want Generations to wait their turn in a queue when the site is busy, so that the site stays usable.
31. As a Creator, I want to be told when GenAI Studio is down, so that I know why making Games doesn't work while playing still does.
32. As a Creator, I want the AI to add a score and a winner only when my idea asks for one, so that Games about the moment don't get a pointless scoreboard.
33. As a Creator, I want my Game to have its own Look (colours, a typeface, corner style), so that it doesn't look like every other Game.

**Uploads**

34. As a Creator with my own tools, I want to upload a Game's code (TypeScript against the SDK, up to a size limit), checked and Playtested the same way, with no AI or key needed, so that I can bring Games made anywhere.
35. As a Creator using another AI, I want a page with a ready-made prompt and the SDK's types, so that my AI writes code that fits the site.

**Publishing, trust and safety**

36. As a Creator, I want to publish and unpublish my own Game, so that I don't wait for anyone.
37. As the owner, I want publishing to refuse names and descriptions with blocked words (and show which), so that the Library stays clean without a review queue.
38. As a Player, I want every Game walled off in the Host's browser with no network of any kind, no access to the site's page, cookies or any Seat's token, and no code of its own on my phone, so that a Game made by a stranger can't take over an account or tell anyone what I did in it.
39. As anyone, I want a "Report a problem" link on every Game's page and in the site's footer that opens an email to the owner, so that I can say a Game is broken or offensive, or anything else, without an account.
40. As a visitor, I want a privacy page that says what's stored, what's sent to the AI, and that Games aren't reviewed before going public, so that I can decide whether to play.
41. As a Player, I want to be reminded on my phone that BoilerGames never asks for my password or email in a Game, so that a fake sign-in box in a Game doesn't fool me.
42. As the owner, I want limits on abuse (message floods, Room Code guessing, filling the Generation queue, too many Uploads or sign-in emails), so that one person can't break the site for everyone. *(Three of them are tightened in BUILD-PLAN's first steps.)*

**Running the site**

43. As an Admin, I want to take any Game down so that it stays down until an Admin lifts that, so that a bad Game can be pulled the day it is reported.
44. As the owner, I want to grant and revoke Admin from the server, so that only people I trust have it.
45. As the owner, I want a new release to be installed only once no Room is open, or at 10:00 UTC (early morning at Purdue) whatever is open, and rolled back if it doesn't start, so that updates don't interrupt game nights.
46. As the owner, I want nightly database backups kept on the server and copied off it, so that losing the server doesn't lose the data.
47. As the owner, I want the site's service to run as its own user with only what it needs, so that a bug in it can't reach the rest of the server.
48. As the owner, I want an eval set I can run on demand that makes a fixed list of Games end to end and reports how many passed, how many Builds they took and how long, so that I know whether a change to the AI's instructions or the Kit helped.
49. As the owner, I want a real group to play the Games for an evening, so that difficulty, timers and balance are tuned on people, not bots. *(To do.)*
50. As a visitor, I want every page's foot, and the privacy page, to say that BoilerGames is a student project for Launchpad, a club at Purdue, and isn't an official Purdue University site, so that its name and its Purdue-only sign-in don't make me think Purdue runs it.

## Implementation Decisions

**Shape of the system**
- One repository of npm workspaces, TypeScript throughout (ADR 0001): **sdk** (what Games are
  written against and the Engine that runs a Match; no dependencies, because it is bundled into
  every Game), **protocol** (the room messages, with a Zod schema for each), **server**, **client**,
  **games** (the Official games and their build) and **playtest** (the Playtest, its runner, and the
  one definition of a Game's bundle, which the games' build uses too). The browser tests sit
  beside the packages. A package is split off only when the code demands it.
- One server process in the AWS project (us-east-2), behind Caddy (HTTPS and `wss://`), under
  systemd, as its own user. It serves the built client and the API. Scaling out isn't planned.
- Stack: Express 5 for the site's HTTP (the game domain's one page is served by plain `node:http`),
  `ws` for WebSockets, Zod for every piece of data that comes from
  outside, React and Vite for the client, Vitest for tests, Playwright for browser tests. The database
  is SQLite, through Node's own `node:sqlite` and plain SQL (ADR 0007). New dependencies need the owner's approval.

**Games (ADRs 0003, 0004, 0006)**
- A Game is one module: `about` (title, Player range, **Look**), logic functions (`start`,
  `onAction`, `onTimer`, `onLeave`, `onJoin`), and two View functions (`screen`, `controller`). The
  logic functions take the state and return a **Step**: the new state, optionally a timer change or
  the end of the Match. The contract is the SDK's Game interface.
- Everything a Player can do is one typed **Action**. Each button, text box, drawing pad and
  tappable shape carries the exact Action it sends, so a View and the code that handles it can't
  disagree without failing the type check.
- State and Actions are plain data, enforced by the compiler. That is what lets a Match be saved,
  resumed and replayed.
- The platform owns time, randomness and the Player list. A Match has one timer; randomness comes
  from a seeded generator; every function is handed the Players currently in the Match.
- A Game with `onJoin` takes late joiners; one without doesn't. A Match may end with scores,
  winners, both or neither.
- A Game's **Look** (colours, a typeface, corner style) is optional, and the site fills its gaps
  from one of two default Looks, light or dark, picked by how bright the Game's own background is
  (light when it sets none). The default text is pure black or pure white, whichever reads better
  on the background. The default accent is the chosen default's own, or the default text colour
  where that accent can't be seen on the background: mid-bright backgrounds (strong reds, blues,
  teals, mid greys) need that. It never borrows the other default's accent, which was chosen for the
  other default's surface. So any single background colour passes on its
  own, which matters because generated Games pick such colours often. The site never changes a
  colour the Game sets. The filled-in Look must be readable, measured as the WCAG contrast ratio:
  text on the background and text on the surface at least 4.5 to 1, the accent (timer, highlights)
  on the background at least 3 to 1. A Look that isn't is refused, with a problem naming both
  colours, the ratio measured and the ratio needed: the games build refuses an Official game's, and
  the Playtest will refuse a generated one's. A Look's typeface is one of six the site serves from
  its own origin, each loaded only by a page whose Look uses it. The site's own pages (home, the
  Lobby, the Library, a Profile and the rest) have three more typefaces, served the same way: Big
  Shoulders Display for headings and big labels, Instrument Sans for text, Permanent Marker for a
  Player's name and nothing else. So a page never asks another host for a font; a page of the site
  loads only those three, and a Match or a Game's page loads, on top of them, only its Game's Look's
  typeface. Inside a Match the Stage and the Controller are drawn in the Look's typeface alone; the
  site's three are for what the site draws around them. Button text is black or white, chosen by the
  site, so it needs no rule. The default Looks and the check live in the SDK, so the checker and the renderer use the same colours.
- Sizes fit together end to end. A Drawing is at most 2,000 whole-number points (about 32 KB as
  JSON). A Game's state is at most 1 MB, saved only in the Host's browser. Each Controller View is
  at most 128 KB, so it fits in one message to a phone; the Screen splits Views across `views`
  messages so none passes the server's 256 KB limit. The Screen's own View never leaves the Host's
  browser and may be as big as the state.
- The Screen's View is drawn for a **Stage** 1,280 pixels wide and as tall as it needs. The site
  scales the Stage to fit the Host's display, centres it, and centres every Part on it, so a Game
  writes for the Stage and never for a particular screen. The taller the View, the smaller it is
  drawn, so it should hold what the room needs to see. The site wraps long lists of Players and
  scores into columns, and a drawing or picture keeps its size before lists do (it may be moved
  beside them), so a Game lists everyone rather than splitting a list up. Phone Views are never
  scaled: a short one sits in the middle of the phone, a tall one scrolls.
- Views are plain data made of Kit Parts, written as object literals. The
  **Picture** Part (shapes at any position, tappable on a phone) is the way out when the ready-made
  Parts aren't enough. There is no Canvas and no Game-written HTML. Only a shape with an Action
  takes taps, over its whole area even when it is unfilled (`fill: "none"`); every other shape lets
  them through, so a number written on a button never stands in its way. To stop a tap, a Game
  leaves the Action out: covering a shape never stopped one, since the Action is still in the View.
- A drawing pad may set `maxPoints` (400 to 2,000). The pad thins a bigger drawing as it sends it,
  every stroke kept with its ends, and the Engine turns away one over the limit, as it does text
  over a text box's `maxLength`. So a Game that keeps many drawings stays under the state's size
  limit without thinning them itself.
- SDK v1 is for turn- and phase-based Games. Real-time play (a tick, a joystick) is a goal for
  SDK v2, and nothing in v1 may rule it out.
- One **Engine** runs every Match: in the Host's browser, in the Playtest and in tests. It calls the
  Game's functions and checks everything they return, so "what a valid Game does" has one definition.
  In the browser the Game shares the Engine's worker and could forge its reply, so the Screen checks
  every reply from the Game frame again itself.
- In the Host's browser the Engine and the Game run in a Web Worker inside a hidden, sandboxed
  **Game frame** (`allow-scripts` only) served from its own domain. Its Content-Security-Policy is
  the network wall: it allows the page's own inline script by its hash and nothing from any URL, so
  a Game can make no request to any origin, the game domain included. The storage wall is partly
  the site's own code: before each Game the frame empties the cache store a browser may give it,
  and the worker removes `caches`, `Worker` and `BroadcastChannel` before the Game's code runs
  (ADR 0004). The Game draws nothing, so the frame shows nothing: it is only a wall. In development
  the frame is the next port up, the same site; its sandbox and policy still apply.
- Every Version records the SDK version it was checked against and runs on that version's frozen
  Engine. The View format is the part phones depend on, so within an SDK version it only grows.
  SDK v1 is frozen once Generations stop turning up major quirks in it: the owner runs Generations,
  reads their results, fixes what they show, and decides when that point is reached. Until then it
  may change in place, with the Official games fixed in the same commit: no Game made so far has to
  keep working.
- Official games are ordinary Games published by the owner. None of the first site's games is
  carried over; new ones are written for the SDK. Four are for players: Full Steam, Odd One Out,
  Read the Room and Mash-Up Monsters. The first three (Sum It Up, Scribble Pick, Allotments) were
  proofs of the SDK and are kept only for the site's own tests: each folder has an `unlisted.txt`,
  and the site serves them but leaves them out of the Library and the Lobby, unless it is started
  with `LIST_UNLISTED_GAMES=1` (the browser tests list them, because they play them).

**Rooms (ADR 0005)**
- The Screen is the referee: it runs the Game and decides every View. The server only passes
  messages along, and a View or an Action is `unknown` to it. It measures each View, without reading
  it, and refuses one over 128 KB, so a Room can't make it hold more than it was sized for.
- Messages are snapshots, never changes: the server sends the whole Room, the Screen sends a phone's
  whole View. The Screen works out who joined or left by comparing Rooms. The contract is
  the protocol package's message schemas.
- The server remembers each Seat's latest View, so a phone that wakes gets it back at once.
- A Room and its Match survive the Screen reloading in the same browser: the Screen saves the Match
  in its own browser storage after every Step and keeps the Room's host token there. Without that
  browser's saved host token nothing can take the Room back: it closes 5 minutes after its Screen
  goes, or 60 seconds if it has no Seats. If the Screen's socket drops without a reload, the Screen
  catches up when it comes back (ADR 0005).
- A second tab or device that takes up a Seat (or the Room) replaces the first: the old page is
  told `closed: replaced` and doesn't reconnect.
- The Host can remove a Player in the Lobby or during a Match; the Game hears it as that Player
  leaving.
- Actions sent while the Screen is away are dropped. Two Players may share a name; the server shows
  the second as "Ada (2)".
- Limits (each a named constant in the server): an Action is at most 64 KB (a Drawing is 32 KB);
  a phone may send 20 messages a second and the
  Screen 100; one address may make 30 wrong guesses a minute (a Room Code or token refused), open 5
  Rooms a minute and have 10 open, and hold 200 sockets; 30 Rooms may be open in all unless the `MAX_ROOMS` setting says
  otherwise (30 is sized for about 256 MB; the live server's settings file, `deploy/boilergames.env`,
  sets 90, for its 2 GB); a socket must say what it is within 10 seconds and answer a ping every
  30. An IPv6 address is counted by its /64 block, since one home connection has that many.
  Joining that succeeds isn't limited per address: a Room's phones share one Wi-Fi, and 16
  Seats bound them.
- Rooms live in memory. The server's parts: rooms (every rule and limit, given `send`, `close` and
  a clock, no sockets); transport (`ws`: refuses a socket from another origin or over the per-address
  cap, pings, drops a socket that doesn't read, checks each message against its schema); the site
  (Express: the client, `/api/library` and each Game's bundle, and `/api/config`, which tells the
  pages where the Game frame is and the limits the site holds a Game and a visitor's text to, so no
  page keeps a copy); and the game domain's server (its one page).

**Making Games**
- A Generation is: Concept → the Creator's approval or edits → Build → Playtest, with failures going
  back to Build. A Revision is the same without a new Concept: it is checked
  against the Game's Concept only when the AI made the Version it changes, and keeps that Version's
  phases and Player count.
- The Concept's phases are structured data, and the Playtest checks the Game against them (every
  phase reached, every Player offered something to do, scores moving when the Concept has scoring),
  not only that the Match ends. There is no AI code review.
- Type errors get their own fast loop and don't use up Builds. The Playtest reports every problem
  it finds, not the first.
- Build starts from a typed skeleton and the SDK's reference, never from an example Game.
- The Playtest runs strict `tsc`, bundles the Game so it can import only the SDK, then plays
  simulated Matches to the end (fewest Players, most Players, most with dropouts, fewest with latecomers). The same checks
  run on Uploads, except those against a Concept, which an Upload doesn't have: an Upload's Playtest
  is what it was before the AI maker.
- Only the Playtest runs Game code on the server, in a locked-down child process with no network.
  The rest of the pipeline only exchanges text with the model and needs no sandbox.
- A Generation's progress is rows in the database, resumable at each stage. Creators use their own
  GenAI Studio key, encrypted at rest; a queue runs a few Generations at once.
- A Generation has one budget: 16 asks of the model. An ask that fails quickly (GenAI Studio busy
  or briefly down) is tried again inside the same ask, after a wait, a few times. Within the
  budget: at most 4 Builds, 4 type fixes per Build, 3 invalid Concepts per draft.
- A model call streams its answer. It is given up when nothing has arrived for 2 minutes, or after
  20 minutes in all; a long answer that keeps coming is not a failure. A failed call is logged with
  why (status, time, which limit), never with the key or the answer.
- Every Generation started counts toward its Creator's day, whatever stops it: 8 Generations and
  10 Revisions a day, one running per account, 2 at once on the site, 20 waiting. Counting only
  some failures let one Creator with a throttled key hold a running slot again and again.
- A Concept waits for its Creator as long as it takes; a Creator's list holds 50.
- The model is `qwen3.8:27b` at Purdue's GenAI Studio. A Creator's key is encrypted with a secret
  kept in a file on the server, outside the database and its backups, so a stolen backup can't
  reveal a key. A Game is labelled "AI-made" once any Version of it came from the AI.
- Every number here is a starting point until the eval set has run against the real model
  (ADR 0008, proposed until then).

**Accounts**
- Sign-in is passwordless: an emailed link, sent through SES. The link opens a page with a button,
  and only pressing the button signs in: mail scanners open every link in an email, and would
  otherwise use the link up before its owner saw it.
- For now only `@purdue.edu` addresses can sign in (decided 2026-11-17), so every account is
  Purdue-verified and there is one kind of account. Games go public without review, and this keeps
  Uploads to people the university can identify. Playing and Hosting need no account. If sign-in
  opens to other addresses later, Purdue-verified becomes a mark on an account again, needed to
  Vote and to start a Generation.
- A page that needs an account sends a signed-out visitor to sign in and brings them back after:
  one of the Creator's own pages, or the Game's page in the Library they wanted to Vote on. Only
  those addresses are kept, never one a stranger could put in a link.
- The server keeps a sign-in link and a session only as a hash, so a copy of the database can't be
  used to sign in as anyone.
- The site sends at most 300 sign-in emails a day, and one visitor can use only a small share of
  them, so nobody can lock everyone else out of signing in.
- Sending email sits behind a small interface, so tests and local development record the link
  instead of sending it.

**The Library and its people**
- A **Vote** is one row: this account is for this Game. It can be given and taken back, by any
  signed-in account, never for one's own Game. There is no vote against a Game, so a Game's total
  is a count that can't go below zero, and nobody can bury a Game they dislike.
- The Library opens sorted by most Votes, ties broken by most Counted plays; A–Z, newest and most
  played can be chosen instead. Official games are ranked like any other Game. The Screen's Lobby
  lists Games in the same order from the same list.
- A Game's page is drawn in that Game's own **Look**, the one its Matches use, which is already
  checked for readable contrast. The description is the only text a Creator writes for it.
- A **Profile** is a public page: the Creator's display name, their **Avatar**, a short description
  they write (at most 300 characters, checked against the blocked words) and their published Games. No uploaded pictures
  and no links: those would turn an unreviewed site into a moderation job. Its address ends in the
  display name (`/profile/<name>`), which is unique and already public, so no account's id is
  told to anyone else; it moves when the name changes. An account has one once it has a display
  name, with or without published Games.
- An **Avatar** is choices, not a picture: which head, eyes and mouth (about 6 of each), which brows
  and nose (about 4 of each), and a face colour and a background colour (8 of each). The account
  stores the choices; the site draws them, at any size, from its own shapes. A new account gets a
  random Avatar, so no page has a blank one. Avatars are shown on a Profile and beside a Creator's
  name on a Game's page and in the Library. Players in a Room have no account and no Avatar.

**Running the site**
- A push to `rewrite` that passes CI makes a release. The server looks for a new one every minute
  and installs it when the site says no Room is open, or at 10:00 UTC regardless, so a tab left
  open overnight can't hold updates back for ever. The owner can install at once by hand. A release
  that fails its check is rolled back. If waiting ever becomes a
  nuisance, the next step is for the server to write its Rooms to a file when it stops and read
  them back when it starts: phones and the Screen already reconnect on their own, and the Match
  itself lives in the Host's browser (ADR 0005), so a Room could ride through a restart.
- The database's tables are made by numbered `.sql` files, one per feature, applied in order when
  the server starts (ADR 0007). No ORM: one would generate a file per change just the same, and
  the site has about ten tables. The files written during development were squashed into one
  baseline, `0001-baseline.sql`, and the live database starts again from it: nothing made during
  development is kept. From there a shipped file is never edited. *(The baseline is written;
  starting the live database again from it is to do, with the owner.)*
- The database is copied to S3 every night and kept up to 60 days. Nothing warns when a backup
  fails: look in the bucket for last night's copy before any demo.
- Deleting an account removes everything the database holds about it, its Games and their code
  included, and overwrites what it deletes; the nightly backups still hold it for up to 60 days,
  which the privacy page says. The button on the site runs the same code the owner's command does,
  and first cancels any Generation of the account that is running.
- Every connection to the database has SQLite's secure delete on: whatever a change frees is
  overwritten with zeros. Turning it on only while an account is deleted was too late: a row
  rewritten earlier (a new Profile description, say) left its old copy, email address and all, in
  the file's free space, where the deletion never reached it.
- An **Admin** is an account the owner marked from the server. An Admin's takedown unpublishes a
  Game and keeps it from being published again until an Admin lifts it. There is no admin page: the
  [OPERATIONS.md](OPERATIONS.md) says how to do both.
- Reports are email: a link that opens a message to hello@boilergames.party. The site stores none.

## Testing Decisions

- Tests check what a module offers the rest of the system, never its insides: a test should survive
  any rewrite of the module that keeps its behaviour.
- The contract is tested by the compiler: the SDK keeps a list of mistakes the type check must
  refuse.
- Games are tested by playing them in the simulator, which is also what the Playtest uses.
- The rooms layer is tested with a fake `send` and a fake clock; the whole server once, in one
  process, over real HTTP and WebSockets.
- The walls are tested by attacking them in a real browser: network requests to outside servers,
  the site and the game domain itself (counted on the servers, not taken from the browser's
  errors), WebRTC, and storage or channels one Game could use to leave something for another. In
  Chromium, Firefox and WebKit, each in a fresh profile and a saved one. (A worker has no page to
  navigate and no parent page to reach, so there is nothing of that kind to attack.)

**What is still to be built is tested at seams that already exist; none is new.**

- *The site's routes, in one process, on a real in-memory database.* Votes, Profiles, Avatars and
  deleting an account are each tested by calling the route a browser would and reading what comes
  back: who may Vote and for what, what a Profile shows and never shows (an email), an Avatar's
  choices refused outside their ranges, an account's rows gone afterwards. Prior art: the tests
  of Games, publishing and the Library, and the test that proves a removed account's bytes are
  gone from the file.
- *The rooms layer, with a fake `send` and a fake clock.* The Action size limit, counting an IPv6
  address by its block, and the answer to "is any Room open?" that a release waits on. Prior art:
  every existing test of a Room's rules and limits.
- *The pipeline, with the scripted fake model.* The single budget of asks, every start counting,
  the cut-off answer, the timed-out type check. No test calls the real model. Prior art: the
  pipeline's own tests.
- *The Engine and the simulator.* The Official games' last-round results and the simulator's
  latecomer run are tested by playing Matches. Prior art: every Game's test.
- *The Screen's and the phone's drivers, without React.* The wake lock, a timer change reaching
  every phone, and a Room that fails to open are tested on those classes with a fake socket.
- *A real browser.* The restyle is checked by the browser tests that already play Matches and
  measure text on the Stage and the phone; the installer's wait by a shell test with a fake
  answer from the site. The Playtest's wall is attacked only on a throwaway server.

## Out of Scope

- Real-time Games, a joystick and Canvas: SDK v2.
- Saving a Match to finish another night, or moving one to another browser.
- A person reviewing Games before they go public.
- Games as free web pages, and Game code on phones.
- Serverless hosting, Postgres, more than one server, and moving the first site's data or games.
- Votes against a Game, and hiding a Game because of its Votes.
- Remixes (a Creator's copy of someone else's Game), and tags.
- Uploaded pictures anywhere, and Avatars for Players in a Room.
- Reports kept on the site, with votes or comments on them; an admin page.
- A written plan a Creator approves before a Revision.
- Leaving a deleted account's Games up.
- A warning when a nightly backup fails.
- Sign-in for addresses outside `@purdue.edu`.

## Further Notes

**Where it stands.** Live at boilergames.party since 2026-11-17: Rooms and Matches, sign-in, Uploads, the Playtest
behind its wall, the Library, counted plays, nightly backups. The AI maker is built and deployed
but switched off. Built since, on branch `finish`, and not live until the owner pushes it: the
fixes and simplifications from the code review of 2026-12-01, the site's visual design on every
page, Votes and the Library's order, Profiles and Avatars, a Game's page in its own Look, the
account-deletion button and the report link. Still to come, in this order (BUILD-PLAN has the
steps):

1. Turning the AI maker on, after one more attack on the Playtest's wall and a live run of the
   eval set. Both need the owner.
2. The owner looking at each restyled page on their own phone.
3. One play-test night with a real group, after the live database is started again from the
   baseline migration.
4. The architecture tour: a page that walks through how all of it works.

Anything above still marked *(to build)* is something the site doesn't do yet.

**Design.** The site's look was chosen in BUILD-PLAN's design step: three directions on three
pages, one picked by the owner, then a mockup of every page, and every page is now built to its
mockup. The owner picked the direction called "Spike Tape" on 2026-12-02, and kept two things the
directions showed that the site didn't have:

- *A colour for each Player.* The server gives each Seat a number: the lowest of 1 to 16 that no
  Seat in the Room holds. The Seat keeps it for as long as it exists, and the server sends it with
  the Room. The site has one colour for each of the 16 numbers, so no two Players in a Room share
  a colour, and shows it wherever the site itself shows that Player: the Screen's Lobby and the
  top of the phone. A number is free again once its Seat is gone; a Seat's id is never used
  twice. A Game never sees the number or the colour; inside a Match the Game's own Look still
  decides every colour.
- *Games on the home page.* The home page shows the first few Games of the Library's list, in the
  Library's order, each with its "made by" line, and a link to the rest.

The phone already shows the Room Code and Game rows already say who made them; both stay.

The owner approved the mockups of every page and the Avatar's shapes the same day. The mockups
drew some things the site didn't have. These small ones were kept:

- The phone's Lobby shows the chosen Game, how many Players are in, and the Player's Seat number.
  The phone learns the chosen Game from the server: the Screen tells the server the Game's title
  when the Host picks it in the Lobby, and the server keeps it on the Room and sends it to every
  phone with the rest of the Room. A reloaded Screen reads it back from there. This made the room
  messages version 2.
- The phone's result shows that Player's own score and place.
- The lost-connection notice has a "Try now" button.
- On a phone the home page puts joining first and tells a Host to use a laptop, with a link to
  open a Room on the phone anyway.
- A Player's colour also shows on the Screen's result.
- The check-your-email page has "Send it again" and "Use another address".
- The Library and the home page's list say how many Games there are.
- A Creator's own Profile has buttons to change the Avatar and to edit the name and description.
- The Avatar's editor draws each option on the Avatar as it is now.

These bigger ones were dropped, and where a mockup shows one the page is built without it: a
Host's "Stop the Match" button, editing a Concept by hand, "Go back to Version" and "See the
Concept" on a Version, drag-and-drop and a live checklist on Upload, a queue position and each
simulated Match's progress on a Generation, and a count of Games out of the limit with a running
Generation as a row on My Games. Anything of these the site already did stays as it was.

On 2026-12-03 the owner agreed to these changes to the approved pages:

- On a phone, the signed-in top bar takes two rows: the wordmark and the Library, then the
  member's Avatar and name and My Games. "Signed in as" and Sign out are on a laptop only; on a
  phone, signing out is on the account's page. At every width the name is underlined, as a link.
- On a phone, a Profile's Avatar sits above the name, so a long name has the whole width.
- The Screen's Lobby shows every Player's whole name, so two Players with the same name can be
  told apart by the "(2)": a name too long for one line wraps inside its strip, and the strip grows
  rather than cut it. The names and the remove button are smaller, so 16 Seats of the longest
  names still fit 1280×720 and 1920×1080 without scrolling.
- In My Games, a row, a Game's or one made with the AI, opens when tapped anywhere on it; on a
  phone it ends in an arrow in place of its Open button. "Upload a new Game" is as wide as the
  sections above it, the link to the GenAI Studio key is under "Made with the AI" (with the AI
  maker off, that section isn't drawn and the link is on its own, quietly, at the end of the page),
  and with nothing yet the page says "You haven't made or uploaded a Game yet."
- The Account page has the display name and the Profile description together, then the "Your
  Profile" card. On a phone, the Avatar's editor keeps Save Avatar pinned to the bottom of the
  window, as the preview is to the top.
- Smaller ones, from the same review. The phone's join form keeps the Room Code and the name after
  a refused code, and the home page's Join card says "No account needed." A phone that lost its
  connection has a link to the home page under "Try now". A Screen that can't reach its Room says
  so after 5 seconds, with "Try now" and a link home. The Lobby has a quiet Home link in its foot
  and shows the chosen Game's description, cut to three lines. On a phone, a Game's page says
  under "Host this Game" to do it on the laptop plugged into the TV. The drawing pad starts on a
  pen that shows on its surface, the site's own pens turn light on a dark surface, every swatch
  has a ring, and Clear waits for a stroke. The Official games show their countdown on the phones
  too (all but Full Steam while its pressure rises: there the timer is a two-second tick, not a
  deadline, and the phone shows the pressure instead), and both sets of rules the AI writes Games
  from say to do the same. A failed Generation
  says what failed in plain words, shows each problem once with its tries under "What the site
  told the AI", and offers "Try again with this idea", which opens the AI maker with the idea
  filled in. Cancelling a Generation or a change asks first.
