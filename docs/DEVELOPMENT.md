# Developing BoilerGames

How to build, test and run the site on your own computer. What BoilerGames is and how its code is
laid out: the [README](../README.md). Running the live server: [OPERATIONS.md](OPERATIONS.md).

Work happens on the branch `rewrite`, and `main` is moved up to it now and then
(`git push origin rewrite:main`). Nothing is ever committed to `main` directly.

## Building and testing

Packages import each other by name (`import { defineGame } from "@boilergames/sdk/v1"`). Every
package's `tsconfig.json` extends the strict `tsconfig.base.json`. What each package holds: the
[README](../README.md#the-code).

You need Node 24. Everything runs from the root folder.

```sh
npm ci             # install every package's dependencies (npm install to add or update one)
npm run build      # tsc compiles sdk, protocol and server to dist/; Vite builds the client and the games
npm run typecheck  # type-check every package, tests included
npm test           # run every package's tests (Vitest)
npm run test:e2e   # the browser tests (Playwright): Chromium, Firefox and WebKit, fresh and saved profiles (see below)
npm run dev        # recompile on every change and restart the server (http://localhost:3000)
npm run dev -- --lan  # the same, reachable from phones on the same Wi-Fi (see "Playing a Room with real phones")
```

`SCREENSHOTS=1 npx playwright test -c e2e/playwright.config.ts screenshots --project=chromium` takes
screenshots of the Lobby and each Official game, on the Screen and a phone, into
`.scratch/rewrite/screenshots/`.

The browser tests need the browsers once: `npx playwright install chromium firefox webkit`, and on
Linux their system libraries: `sudo npx playwright install-deps`. They build most of what they need
themselves, into `e2e/.build/`, but not the Playtest's runner, which their uploads run: run
`npm run build` first.

Not every browser test runs everywhere (`e2e/playwright.config.ts` decides): about 170 runs, where
running everything six times took about 330.

- The attacks on the walls around a Game (`walls`) run in all three browsers, each in a fresh
  profile and a saved one: browsers differ in what they let a frame reach, and in what they keep.
- The saved profiles also run the Game frame's tests and the accounts tests (`frame`, `accounts`),
  where what a browser has stored matters. Nothing else runs in them.
- Plain form pages (`creator`, `generation`, `key`, `library`, `make`, `privacy`) run in Chromium
  only: they check the server's answers and the client's code, which are the same in every browser.

## Signing in and uploading a Game, on your own computer

1. `npm run dev`, and open http://localhost:3000.
2. Sign in with any `@purdue.edu` address. No email is sent while developing: the server prints the
   sign-in link to its console (the terminal running `npm run dev`). Open that link in the same
   browser and press **Sign in**, then pick a display name.
3. **My Games** (http://localhost:3000/my/games): choose a Game's `.ts` file or paste its code, and
   upload it. The real Playtest checks it, in a child process with no wall around it: fine for your
   own code on your own computer, and never how the server runs it (`PLAYTEST_SOCKET` below).
4. When it is ready, **Play it** opens a Screen with a Room on that Version; **Publish** puts it in
   every Screen's list of Games.

Without `DATABASE_FILE` the database is in memory, so every restart forgets every account and Game.
To keep them: `DATABASE_FILE=dev.db npm run dev` (`*.db` files are never committed).

## Settings

Settings, as environment variables: `HOST` (`localhost`: only this computer can reach the server),
`PORT` (3000) and `FRAME_PORT` (the next one up); `SITE_ORIGIN`
(`http://localhost:3000`), the only origin whose pages may open a WebSocket; `MAX_ROOMS` (30), how
many Rooms may be open at once; `FRAME_URL`, where the Game frame's page is served (the next port
up in development). Behind a proxy such as Caddy, set `TRUST_PROXY=1`, so the
per-address limits see each phone's own address (the one the proxy appended to X-Forwarded-For)
rather than the proxy's. `LIST_UNLISTED_GAMES=1` puts the three Official games kept only for tests
(Sum It Up, Scribble Pick, Allotments) back in the Library and the Lobby, to try them by hand.

`DATABASE_FILE` is the database (SQLite, one file; ADR 0007). The server applies the migrations in
`server/migrations` at start, copying the file beside itself first if it already holds data. Without
`DATABASE_FILE` the database is in memory and forgotten on every restart, which is fine while
developing; with `NODE_ENV=production` the server refuses to start without it.

`MAIL=ses` sends the sign-in emails through Amazon SES, from `sign-in@boilergames.party`, in
`AWS_REGION` (us-east-2 unless set), signed with the server's own AWS role. Without `MAIL`, emails
are kept in memory and each one's link is printed to the console, so signing in works while
developing; with `NODE_ENV=production` the server refuses to start without `MAIL=ses`.

`PLAYTEST_SOCKET` is the Unix socket of the Playtest's walled runner (`deploy/boilergames-playtest.socket`
and `boilergames-playtest@.service`, whose runs share one budget in `boilergames-playtest.slice`,
inside `boilergames.slice` beside the site). Without it, a Playtest runs in a child process with no wall,
which is only for developing; with `NODE_ENV=production` and no `PLAYTEST_SOCKET`, there is no
Playtest at all, so Uploads are refused. `deploy/attack-playtest.sh` attacks the wall, on a
throwaway server only: 39 attacks, last run 2026-12-02. Seven of them, on the local sockets under
`/run`, got through until the runner was given an empty `/run` of its own; with that line all 39
were contained in 4 runs out of 4. That line reaches a server only when `deploy/setup-server.sh` is
run there again.

## The AI maker while developing

The AI maker (a Creator's idea made into a Game, with their own Purdue GenAI Studio key; ADR 0008)
needs three settings, and the Playtest. `GENAI_BASE_URL` and `GENAI_MODEL` say which model it asks:
GenAI Studio is `https://genai.rcac.purdue.edu/api`, and `qwen3.8:27b` is the model measured (below).
`KEY_SECRET_FILE` is a file holding the secret Creators' keys are encrypted with, 64 hexadecimal
characters made with `openssl rand -hex 32`. Without all three (or without a Playtest) the maker is
off: its pages say it isn't available yet and its routes refuse, and a Creator can still see and
delete a saved key. A setting that is wrong stops the server from starting: one of the two model
settings without the other, an address that isn't https in production, or a key secret file that
doesn't hold exactly 64 hexadecimal characters.

To try the maker while developing, with a scripted fake model that reaches nothing:
`openssl rand -hex 32 > dev.key && GENAI_BASE_URL=fake KEY_SECRET_FILE=dev.key npm run dev`
(`GENAI_BASE_URL=fake` is refused in production). The fake designs every idea as the same small
Game; an idea holding `[fail]` gets no usable Concept, so a failed Generation can be seen too.

## The eval set

The eval set (12 varied ideas, run through the whole maker one at a time) measures a change to the
maker's instructions: `npm run build && npm run eval -w @boilergames/server` runs it on the fake and
writes `eval-report.txt` and `eval-report.json`. Against the real GenAI Studio it needs `--live`
and the owner's key in `GENAI_KEY` (type it with `read -rs GENAI_KEY && export GENAI_KEY`, so it stays
out of the shell's history), spends that key on 12 Games, and is the owner's decision each time. It
sends the key only to a `purdue.edu` https address, and stops at a rejected key or an outage. Each
failed call in the report says why: its HTTP status, how long it took, whether the 2-minute idle
limit or the 20-minute overall limit fired, and how much of the answer had arrived.

The full live runs so far, both on 3 December 2026:

| Model | Release | Passed | Asks | Builds | Type fixes | Time | Slowest idea |
|---|---|---|---|---|---|---|---|
| `qwen3.8:27b` | 9983bf5 | 12 of 12 | 46 | 17 | 14 | 2 h 42 min | 31 min |
| `gpt-oss:120b` | 2863ef1 | 9 of 12 | 67 | 25 | 24 | 51 min | 10 min |

Neither had a failed call. In the `gpt-oss:120b` run the three failures each asked Players to type a
number, which the Playtest's simulated Players then never did; release 9983bf5 has them type one a
third of the time, and gives the model's starting file the Part types. So the two runs differ in
model and in those fixes, not one alone. Each is one run: a first measurement, not a settled number.

## The Game frame, the client alone, and CI

The server also serves the Game frame on the next port up (http://localhost:3001/v1/), from
`client/dist-frame`, which `npm run build` makes. It is built outside `client/dist` on purpose:
the site serves `client/dist`, and must never serve the frame's page from its own origin.

`npm run dev -w @boilergames/client` serves the client with Vite's own dev server, which reloads
the page on every change.

The type check and the tests read the other packages' TypeScript source directly, so they never
need a build first. CI (`.github/workflows/test.yml`) runs on every push and pull request: one job
runs the type check, the build and the tests; two more, side by side, install the three browsers
and each run half of the browser tests (`--shard`), keeping each failed test's trace and screenshot.

## Playing a Room with real phones

The phones and the computer showing the Screen must be on the same Wi-Fi.

1. `npm ci`, then `npm run build` (again whenever the client or the Games change).
2. `npm run dev -- --lan`. It serves the site and the Game frame on this computer's network address
   instead of only to itself, and prints the addresses to use, such as
   `http://192.168.1.20:3000/screen` for the Screen and `http://192.168.1.20:3000/play` for phones.
3. On the computer, open the printed Screen address: that address, not `localhost`, because the
   server only accepts the pages of the site's own address (`SITE_ORIGIN`, which `--lan` sets).
4. On each phone, open the printed `/play` address and type the Room Code from the Screen.

`--lan` picks the first Wi-Fi or Ethernet address it finds and lists the others; name the right one
with `--lan=192.168.1.20` if it picks wrong.

What is different from the deployed site:
- Plain http from a network address is not a secure context. Nothing breaks, but phones can't be
  kept awake during a Match (the wake lock is unavailable): set their screen timeout longer.
- The site and the Game frame differ only by port, so to the browser they are the same site; in
  production the frame has its own domain (ADR 0004). The frame's sandbox and CSP still apply.
- If a firewall on the computer blocks ports 3000 and 3001, phones get nothing. On Linux with ufw:
  `sudo ufw allow 3000:3001/tcp`.

### When the server runs in WSL2

By default WSL2 sits behind a private network inside Windows: its address (`172.x.x.x`, what
`hostname -I` shows) can't be reached from the Wi-Fi. On the Windows side, one of:

**Mirrored networking** (Windows 11 22H2 or later). Then WSL2 has the Windows computer's own Wi-Fi
address, and `npm run dev -- --lan` finds it.
1. In `%UserProfile%\.wslconfig` (create it if needed):
   ```ini
   [wsl2]
   networkingMode=mirrored
   ```
2. In PowerShell: `wsl --shutdown`, then open WSL again.
3. Let the Wi-Fi in, in PowerShell as administrator:
   ```powershell
   Set-NetFirewallHyperVVMSetting -Name '{40E0AC32-46A5-438A-A0B2-2B479E8F2E90}' -DefaultInboundAction Allow
   ```
   (That GUID names WSL. To undo: the same with `-DefaultInboundAction Block`.)

**Port forwarding** (any Windows), in PowerShell as administrator, with the WSL address from
`hostname -I` in WSL:
```powershell
netsh interface portproxy add v4tov4 listenaddress=0.0.0.0 listenport=3000 connectaddress=172.28.125.110 connectport=3000
netsh interface portproxy add v4tov4 listenaddress=0.0.0.0 listenport=3001 connectaddress=172.28.125.110 connectport=3001
New-NetFirewallRule -DisplayName "BoilerGames dev" -Direction Inbound -Protocol TCP -LocalPort 3000,3001 -Action Allow -Profile Private
```
Then in WSL, with the Windows computer's Wi-Fi address (from `ipconfig` on Windows):
`npm run dev -- --lan=192.168.1.20`. The WSL address changes when WSL restarts; then redo the two
`portproxy` lines. To remove them: `netsh interface portproxy reset`.

Either way, Windows must count the Wi-Fi as a Private network (Settings, Network, the Wi-Fi's
properties), or its firewall turns the phones away.

What was tested: `--lan` binds every interface and prints the addresses; the Screen and phones work
in Chromium, Firefox and WebKit from the WSL2 network address on the same computer, where pages are
not a secure context; without `--lan` the server answers only `localhost`. Not tested: a real phone,
and every Windows-side step above (mirrored networking, the firewall commands, port forwarding).
