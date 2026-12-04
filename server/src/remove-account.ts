/**
 * Removes an account and everything of it from the site's database, and from each copy of the
 * database the server made before a migration, which sit beside it: the same removal the site's
 * "Delete my account" button runs (db/remove-account.ts, removeAccountEverywhere). For an account
 * whose owner can't sign in to press the button, or asks by email. Run on the
 * server, as the site's user, from the release's folder (docs/OPERATIONS.md, "Removing an account by hand"):
 *
 *   sudo -u boilergames /usr/local/bin/node /opt/boilergames/current/server/dist/remove-account.js
 *
 * It asks for the email address on its standard input, not as an argument: sudo writes every command
 * line it runs to the server's log, and the address of someone who asked to be removed mustn't stay
 * there.
 *
 * The site can keep running: the database takes one writer at a time and waits up to 5 seconds for
 * its turn. Each file is opened without migrating it. What is removed is overwritten, and each
 * file's write-ahead log emptied (db/remove-account.ts); if the site is too busy for that, it says so.
 */
import { createInterface } from "node:readline/promises";
import { DatabaseSync } from "node:sqlite";
import { removeAccountEverywhere, type RemovedFrom } from "./db/remove-account.js";

const file = process.env["DATABASE_FILE"] ?? "/var/lib/boilergames/boilergames.db";
const asking = createInterface({ input: process.stdin, output: process.stdout });
const email = (await asking.question("The email address of the account to remove: ")).trim();
asking.close();
if (!email.includes("@")) {
  console.error("That isn't an email address. Nothing was removed.");
  process.exit(1);
}

// The database, opened without migrating it. Its copies are found beside it (db/remove-account.ts).
const db = new DatabaseSync(file, { enableForeignKeyConstraints: true, timeout: 5_000 });
let files: RemovedFrom[];
try {
  files = removeAccountEverywhere(db, email);
} finally {
  db.close();
}

let found = false;
let logsEmptied = true;
for (const { file: each, removed, logEmptied } of files) {
  if (!logEmptied) {
    logsEmptied = false;
    console.error(`${each}: the site was too busy to let its write-ahead log be emptied.`);
  }
  if (removed === undefined) {
    console.log(`${each}: no such account.`);
    continue;
  }
  found = true;
  console.log(
    `${each}: removed the account, ${removed.generations} Generation(s) with ${removed.generationSteps} step(s), ${removed.games} Game(s), ${removed.versions} Version(s), ${removed.plays} count(s) of plays, ${removed.votes} Vote(s), ${removed.sessions} session(s), ${removed.genaiKeys} GenAI Studio key(s) and ${removed.signInLinks} sign-in link(s).`,
  );
}
if (!found) {
  console.error("There is no account with that email address. Nothing was removed.");
  process.exitCode = 1;
}
if (!logsEmptied) {
  console.error("Stop the site (systemctl stop boilergames), run this again with the same address, then start it (systemctl start boilergames).");
  process.exitCode = 1;
}
