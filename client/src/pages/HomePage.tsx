// The front page: host a Room on this screen, or join one from a phone. Neither needs an account;
// the line at the top says who is signed in, for what comes later (making Games).
import { SignedInLine } from "../account/SignedInLine.js";
import { Notice } from "./Notice.js";
import { PageShell } from "./PageShell.js";

export function HomePage() {
  return (
    <PageShell name="page-home">
      <SignedInLine />
      <h1>BoilerGames</h1>
      {/* While the rewrite is under way: the README and its screenshots show the earlier site. Take out when they match again. */}
      <Notice role="note">
        <strong>Under reconstruction.</strong> This site is being rebuilt, so what you see here doesn't match the project's README and screenshots yet.
      </Notice>
      <p>Party games on a shared screen, played from your phones.</p>
      <nav className="home-choices">
        <a className="page-button" href="/screen">
          Host a Room
        </a>
        <a className="page-button page-button-quiet" href="/play">
          Join a Room
        </a>
      </nav>
      <p>
        <a href="/library">Browse the Library</a>: every Game you can host.
      </p>
    </PageShell>
  );
}
