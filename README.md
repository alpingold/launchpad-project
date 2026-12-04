# BoilerGames

Party games for one shared Screen and everyone's phones, and the tools to make your own.

This branch (`rewrite`) is a from-scratch rewrite in TypeScript, and it is what runs at
[boilergames.party](https://boilergames.party): every push here that passes its tests is deployed
(see [How the site is deployed](#how-the-site-is-deployed)). The first site's code is on `main`.

- What it is and the decisions behind it: [docs/SPEC.md](docs/SPEC.md)
- The order of work: [docs/BUILD-PLAN.md](docs/BUILD-PLAN.md)
- The words it uses: [GLOSSARY.md](GLOSSARY.md)
- Lasting decisions: [docs/adr/](docs/adr/)

## The packages

One repository of npm workspaces, each a folder at the root:

| Package  | What it holds                                                          |
| -------- | ---------------------------------------------------------------------- |
| `sdk`    | What Games are written against (`sdk/src/v1`), with no dependencies    |
| `protocol` | The messages between the Screen, the server and the phones (Zod)     |
| `server` | The one server process                                                 |
| `client` | The site's pages (React, built by Vite)                                |
| `games`  | The Official games, each built into one bundle the Game frame runs     |
| `playtest` | The Playtest: type-checks, bundles and plays a Game's source; the one definition of a bundle |

Packages import each other by name (`import { defineGame } from "@boilergames/sdk/v1"`). Every
package's `tsconfig.json` extends the strict `tsconfig.base.json`.

## Working on it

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

### Signing in and uploading a Game, on your own computer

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

## How the site is deployed

One small server (an EC2 `t4g.small` in us-east-2) runs the Node process behind Caddy, which
handles HTTPS for both domains. Everything the server needs is in [`deploy/`](deploy).

A push to `rewrite` deploys itself, without anyone logging in to the server:

1. CI type-checks, builds, and runs the unit and browser tests.
2. If all are green, CI packs the build (`deploy/package-release.sh`) and publishes it as a GitHub
   Release named after the commit.
3. Once a minute the server asks GitHub for the newest release (`deploy/check-release.sh`). If it
   isn't the one running, the server asks the site how many Rooms are open, and waits while any is
   (see below).
4. Once none is, it downloads the release, checks its checksum, switches to it, and checks that the
   site and the Game frame answer. If they don't, it switches back (`deploy/install-release.sh`).

The server fetches; nothing reaches in. GitHub holds no AWS credentials, the server has no SSH
port open, and the site's own user can read its code but not change it.

**A release waits for an empty site.** Installing a release restarts the site, and Rooms live only
in the server's memory, so a restart ends every game being played. So:

- A new release is installed by the first check, a minute apart, that finds no Room open. On a
  quiet site that is within a minute of CI finishing, as before.
- The wait ends at 10:00 UTC (5:00 in the morning at Purdue in winter, 6:00 in summer) whatever is
  open: at the first 10:00 UTC after the wait began. A Screen left open in a tab overnight keeps
  its Room open, and without an end it would hold updates back for ever. So a release never waits
  more than a day, and a newer release that arrives during a wait doesn't start it again.
- The site answers the question at `/internal/open-rooms`, and only to a program on the server
  itself: the site refuses any request that came through Caddy, and Caddy refuses `/internal/` too.
  Visitors get a plain 404.
- If the site doesn't answer at all, the release is installed: a site that is down has no Rooms to
  protect, and the new release may be what brings it back.
- When a wait begins, and when 10:00 UTC ends one, the server's log says so:
  `journalctl -u boilergames-release`.
- **To install a release at once**, whatever is open, run `boilergames-install-release <commit id>`
  on the server: it never waits. From a signed-in AWS CLI:
  `aws ssm send-command --document-name boilergames-deploy --instance-ids <server> --parameters releaseId=<commit id>`.
  This closes every open Room.

Worth knowing:
- The same command goes back to an earlier release: give it that release's commit id.
- A release that fails to install is not retried every minute; fix it with a new commit.
- The server's settings are `deploy/boilergames.env`, installed as `/etc/boilergames.env`. A changed
  setting, service file, Caddyfile or release script (the check that waits is one) is not deployed
  by a push: run `deploy/setup-server.sh` again,
  then `sudo systemctl restart boilergames`, since the site reads its settings only when it starts.
- Both domains' DNS records must point straight at the server (at Cloudflare: "DNS only"). Caddy
  needs that to get certificates, and nothing may sit in front of the game domain that could change
  its Content-Security-Policy header (ADR 0004).

### Turning on the AI maker

The maker is on: `deploy/boilergames.env` has its three settings (since 2026-12-03). So a server,
the live one or a throwaway, needs the key secret before the site starts, in this order:

1. Run `deploy/setup-server.sh`. It installs the settings, and the Playtest's service file with the
   line that hides the secret from the Playtest's runs. It doesn't restart the site.
2. Make the key secret, readable by the site's user only, outside the database's folder (the
   nightly backups copy the database alone, so they never hold it). The command refuses to replace
   a secret that is already there (`set -C`): a new secret makes every saved key unusable.
   `sudo sh -c 'set -C && umask 027 && openssl rand -hex 32 > /etc/boilergames-key-secret && chgrp boilergames /etc/boilergames-key-secret'`
3. `sudo systemctl restart boilergames` (or install a release): the settings are read only when
   the site starts.
4. Check: `curl -s https://boilergames.party/api/config` says `"aiMaker":true`.

To turn the maker off again, take the three lines out of the settings, run step 1 and restart.

With `KEY_SECRET_FILE` set, a missing or damaged secret file stops the site from starting, on
purpose: make it again (step 1) and restart. A new secret loses every saved key: the key page says
so, and each Creator saves theirs again. Never put the secret in the database, a backup or git.

### The database's backups

Accounts and Games live in one file on the one server, so every night at 09:00 UTC a timer
(`boilergames-backup.timer`) runs `deploy/backup-database.sh`. It makes a complete copy of the
database while the site keeps running, checks the copy, compresses it and uploads it to the S3
bucket `boilergames-party-backups` as `database/<the time>.db.gz`. The bucket stops listing a copy after
30 days and deletes it for good 30 days after that, so a copy exists for up to 60 days. (The second
30 days is what stops anyone, the server included, from destroying a backup by writing over it.) The server may only add files there: it can't read or delete them, so a break-in on the
server can't reach the backups. At most a day of changes can be lost.

Did last night's run work? On the server: `systemctl status boilergames-backup.service`. Nothing
warns anyone when it fails, so look now and then (`aws s3 ls s3://boilergames-party-backups/database/`
from a signed-in AWS CLI lists the copies).

To put a backup back, from a signed-in AWS CLI download one and unpack it:

    aws s3 cp s3://boilergames-party-backups/database/<name>.db.gz . && gunzip <name>.db.gz

Then on the server, as root: stop the site (`systemctl stop boilergames`), move the old
`/var/lib/boilergames/boilergames.db`, `.db-wal` and `.db-shm` aside, put the unpacked file there as
`boilergames.db` owned by `boilergames`, and start the site again.

### Starting again from an empty database

A release refuses to start on a database made by migration files it doesn't have: it says so in
the log, changes nothing, and the installer goes back to the release before it. That happens once,
on purpose: `server/migrations/0001-baseline.sql` replaced the eleven files written during
development, and the live database starts again from it, empty. Every account, Game and count of
plays is gone from the site; the nightly backups keep the old database for up to 60 days.

On the server, as root, in this order:

1. See that last night's backup worked (above), or make one now:
   `systemctl start boilergames-backup.service`.
2. Stop the check for new releases, then the site:
   `systemctl stop boilergames-release.timer && systemctl stop boilergames`.
3. Delete the database, its two side files, and the copies the server made before earlier
   migrations:

       rm -f /var/lib/boilergames/boilergames.db /var/lib/boilergames/boilergames.db-wal /var/lib/boilergames/boilergames.db-shm /var/lib/boilergames/boilergames.db.backup-*

   Delete them, don't rename them: removing an account (below) only reaches files with these
   names, so an old database kept under another name would keep everyone in it.
4. Don't start the site yet: the release still installed would make a new database from its own
   eleven files, which the new release refuses just the same. Install the new release, which starts
   the site and makes the empty database: `boilergames-install-release <its commit id>`. Then
   `systemctl start boilergames-release.timer`.
5. Sign in on the site, and make the account an admin again (below).

There is no going back past this: a release from before the baseline refuses the new database
too, and leaves a copy of it beside it at each try. If the new release is installed while the old
database is still there, nothing is lost: it refuses to start, the installer puts the earlier
release back within half a minute (open Rooms are closed by the restart), and the once-a-minute
check won't try that release again, so install it by hand after step 3.

### Removing an account by hand

A member deletes their own account on the site: signed in, their name at the top of a page leads to
`/account`, and "Delete my account" there asks them to type their email address, then removes the
account and signs the browser out (`DELETE /api/me` in `server/src/sign-in.ts`, tested through the
route in `server/src/delete-account.test.ts`). Nobody has to write to the owner for it.

The command below runs the same removal (`removeAccountEverywhere` in
`server/src/db/remove-account.ts`), for the one case the button can't cover: someone who can no
longer sign in and writes to hello@boilergames.party instead. Check that the message comes from the
address the account signs in with. Then, on the server, as the site's user:

    sudo -u boilergames /usr/local/bin/node /opt/boilergames/current/server/dist/remove-account.js

It asks for the email address and reads it as you type it, rather than taking it on the command
line: sudo writes every command line to the server's log, and the address of someone who asked to
be removed mustn't stay there. (The command that makes an admin, below, does put the admin's address
on its command line.)

It removes everything the database keeps about the account, in one transaction per file, in the
order the tables' keys allow (`server/src/db/remove-account.ts`, tested on a database in memory):

1. its Generations' steps, then its Generations, with the ideas, Concepts and code the AI wrote
   (a Generation points at the Game and Version it made, so they go first);
2. its Games are unpublished (a Game and its published Version point at each other, so that link
   goes first);
3. every Version of its Games, with their code;
4. its Games' counts of plays, the Votes its Games were given and the Votes it gave;
5. its Games;
6. its sessions;
7. its GenAI Studio key, encrypted;
8. sign-in links sent to its address;
9. the account.

It does the same in each copy the server made of the database before a migration (up to three,
`/var/lib/boilergames/boilergames.db.backup-*`), which would otherwise keep the account. For each
file it prints how many of each went, or that the account isn't in it. The site can keep running
while it does.

What it removes is overwritten with zeros, not only marked as free space (SQLite's `secure_delete`),
and each file's write-ahead log is then emptied, so the code and the address can't be read back out
of the files. If the site is too busy for the log to be emptied within 5 seconds, it says so: stop
the site (`systemctl stop boilergames`), run it again with the same address, and start the site.

A published Game of the account's leaves the Library and the Lobby at once, and its code is refused
from then on. A Room playing it at that moment finishes its Match on the code it already has, but a
reload of that Screen can't load the code again and says so. Nothing else needs doing.

The nightly copies still hold the account until each is deleted for good, up to 60 days after it was
made: tell the person so in the reply.

### Admins, and taking a Game down

Uploaded Games are public as soon as their Creator publishes them, without review, so an admin can
take any Game down. There is no page for it, on purpose: one person does this, rarely. An account is made an admin by hand,
on the server, as the site's user, with the account's email address:

    sudo -u boilergames /usr/local/bin/node -e 'const db = new (require("node:sqlite").DatabaseSync)("/var/lib/boilergames/boilergames.db"); console.log(db.prepare("UPDATE accounts SET admin = 1 WHERE email = ?").run(process.argv[1]).changes, "account(s) made an admin")' someone@purdue.edu

(`admin = 0` undoes it.) Then, signed in on the site as that account, in the browser's console on
any of the site's pages, with the `playId` that `/api/library` lists for the Game (or the Game's own `id`),
to take it down:

    fetch("/api/admin/games/<id>/take-down", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).then((r) => r.json()).then(console.log)

The Game leaves the list at once, and its code is refused to everyone but its Creator. The takedown
sticks: its Creator can't publish it again (their page for it says an admin took it down), though
they can still upload Versions and play them privately. To lift it, so the Creator may publish
again (nothing is published by lifting it):

    fetch("/api/admin/games/<id>/lift-takedown", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).then((r) => r.json()).then(console.log)

Either id works for both; once the Game is down the list no longer shows it, so use the Game's own
id, which the first command answers with. The server's log names the admin and the Game each time.

### Reports of a problem

"Report a problem", at the foot of every page and on every Game's page, is a link that opens an
email to hello@boilergames.party in the visitor's own mail program, with the address written beside
it. From a Game's page the subject names the Game and the message begins with its Game id, which is
the id the takedown above takes. The site sends and stores nothing about a report: there is no
route, table or admin page for them, only the owner's inbox.
