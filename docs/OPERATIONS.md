# Running the live site

How boilergames.party is deployed, backed up and looked after. What BoilerGames is: the
[README](../README.md). Working on it on your own computer: [DEVELOPMENT.md](DEVELOPMENT.md).

## How the site is deployed

One small server (an EC2 `t4g.small` in us-east-2) runs the Node process behind Caddy, which
handles HTTPS for both domains. Everything the server needs is in [`deploy/`](../deploy).

A push to `rewrite` deploys itself, without anyone logging in to the server:

1. CI type-checks, builds, and runs the unit and browser tests.
2. If all are green, CI packs the build (`deploy/package-release.sh`) and publishes it as a GitHub
   Release named after the commit.
3. Once a minute the server asks GitHub for the newest release (`deploy/check-release.sh`). If it
   isn't the one running, the server asks the site how many Rooms are open, and waits while any is
   (see below).
4. Once none is, it downloads the release, checks its checksum, switches to it, and checks that the
   site and the Game frame answer. If they don't, it switches back (`deploy/install-release.sh`).

A push to `main` deploys nothing: `main` only follows `rewrite` (see [DEVELOPMENT.md](DEVELOPMENT.md)).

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

## Turning on the AI maker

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

## The database's backups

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

## Starting again from an empty database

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

## Removing an account by hand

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

## Admins, and taking a Game down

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

## Reports of a problem

"Report a problem", at the foot of every page and on every Game's page, is a link that opens an
email to hello@boilergames.party in the visitor's own mail program, with the address written beside
it. From a Game's page the subject names the Game and the message begins with its Game id, which is
the id the takedown above takes. The site sends and stores nothing about a report: there is no
route, table or admin page for them, only the owner's inbox.
