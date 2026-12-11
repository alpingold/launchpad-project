# BoilerGames

Party games for one shared screen, played from everyone's phones, and an AI game maker that turns
an idea into a new game.

**Live at [boilergames.party](https://boilergames.party).** BoilerGames is a student project for
Launchpad, a club at Purdue. It isn't an official Purdue University site.

## What it does

![A Match of Read the Room: the question on the Screen, and one Player's phone beside it with a scale from 0 to 10 to tap](docs/images/match-with-phone.png)

- **Host and play.** A Host opens a Room on a laptop plugged into a TV and gets a four-letter Room
  Code. Everyone else joins from their phone's browser with the code and a name: no app, and no
  account needed to play.
- **The Library.** Every published Game, with search, player counts and Votes. The four Official
  games are Full Steam, Mash-Up Monsters, Odd One Out and Read the Room.
- **Make a Game with AI.** A Creator signs in with a Purdue email and describes an idea. The AI
  drafts a Concept (the phases, what the Screen and each phone show, what ends each phase), which
  the Creator can edit before approving it. Then the AI writes the Game, and the Playtest checks it
  before it can be published. It runs on the Creator's own Purdue GenAI Studio key.
- **Upload a Game.** A Creator who writes a Game in TypeScript against the SDK can upload it
  instead, and it goes through the same Playtest.

| The Screen's Lobby: the Room Code, the Players and the Game chosen | A Game's page in the Library, in that Game's own Look |
| --- | --- |
| ![The Screen's Lobby with seven Players and Read the Room chosen](docs/images/screen-lobby.png) | ![Read the Room's page in the Library](docs/images/library-game.png) |

## How it works

- **A Game is plain functions over plain data.** Its logic (`start`, `onAction`, `onTimer`, …)
  takes the state and returns the next one, and its two views return what the Screen and each
  phone show, built from the site's Kit of Parts: buttons, text boxes, a drawing pad, cards to tap,
  a timer. A Game never draws anything or touches the network; the site draws its Views. That keeps
  every Game checkable, testable and replayable, which is what makes AI-written Games workable.
- **The Screen is the referee.** The Host's browser runs the Match. The server only passes
  messages between the Screen and the phones over WebSockets, each checked against a Zod schema.
- **Untrusted code is walled off.** On the Screen, a Game runs in a Web Worker inside a sandboxed
  iframe on a separate domain, whose Content-Security-Policy blocks every request. On the server,
  only the Playtest runs Game code, in a locked-down service with no network. After a fix, a suite
  of 39 attacks on that wall, run on a throwaway server, was contained in 4 runs out of 4.
- **No AI reviews the AI.** Strict TypeScript catches mistakes in a fast fix loop, then the
  Playtest plays simulated Matches (fewest and most Players, dropouts, latecomers) and checks the
  Game against its Concept. On a set of 12 varied ideas, all 12 became working Games with
  `qwen3.8:27b` (one full run so far).
- **It deploys itself.** A push that passes CI becomes a GitHub Release. The server pulls it, waits
  until no Room is open, installs it, checks that the site answers, and rolls back if it doesn't.
  GitHub holds no AWS credentials and the server has no SSH port open. Nightly backups go to an S3
  bucket the server can add to but can't read or delete.

## Tech stack

- **Language:** TypeScript throughout, in one repository of npm workspaces
- **Client:** React 19, built with Vite
- **Server:** Node 24, Express 5, `ws` for WebSockets, Zod for every piece of outside data
- **Database:** SQLite through Node's built-in `node:sqlite`, with hand-written SQL and migrations
- **Tests:** Vitest; Playwright in Chromium, Firefox and WebKit; GitHub Actions for CI
- **Hosting:** AWS (one EC2 server, SES for passwordless sign-in emails, S3 for backups), Caddy
  for HTTPS

## The code

| Package    | What it holds                                                                     |
| ---------- | --------------------------------------------------------------------------------- |
| `sdk`      | What Games are written against (`sdk/src/v1`) and the Engine that runs a Match    |
| `protocol` | The messages between the Screen, the server and the phones (Zod)                  |
| `server`   | The one server process, including the AI maker                                    |
| `client`   | The site's pages (React, built by Vite)                                           |
| `games`    | The Official games, each built into one bundle the Game frame runs                |
| `playtest` | The Playtest: type-checks, bundles and plays a Game's source                      |

The Official games in [`games/src/`](games/src) are good examples of what a Game looks like.

## Run it locally

You need Node 24.

```sh
npm ci          # install every package's dependencies
npm run build   # build the server, the client and the games
npm run dev     # http://localhost:3000
```

To sign in, use any `@purdue.edu` address: no email is sent while developing, and the server prints
the sign-in link in its terminal. Tests, settings and playing with real phones are in
[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## More

- [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md): building, testing, settings, the AI maker's eval set
- [docs/OPERATIONS.md](docs/OPERATIONS.md): how the live site is deployed, backed up and looked
  after
- [docs/SPEC.md](docs/SPEC.md): what the site is and the decisions behind it
- [docs/adr/](docs/adr/): the lasting decisions, one per file
- [GLOSSARY.md](GLOSSARY.md): the words the project uses

## License

[MIT](LICENSE)
