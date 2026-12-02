// /library/<id>: one Game's page, by its Game id (an Official game by its name), and Host this Game,
// which opens a Screen offering it, and Report a problem with this Game, which opens an email to the
// owner. In the site's own style for now: wearing the Game's Look, its Votes and its Creator's
// Avatar each have a place here when they are built.
import { useEffect, useState } from "react";
import { hostAddress, libraryEntry, madeByWords, playersFact, playsFact, type LibraryEntry } from "../library/library-api.js";
import { Notice } from "./Notice.js";
import { PageShell } from "./PageShell.js";
import { CreatorName, MadeByLabel, ReportProblem } from "./site-parts.js";

export function LibraryGamePage({ id }: { id: string }) {
  const [game, setGame] = useState<LibraryEntry | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void libraryEntry(id).then((reply) => {
      if (reply.ok) setGame(reply.value);
      else setError(reply.status === 404 ? "There's no such Game in the Library. It may have been unpublished." : reply.error);
    });
  }, [id]);

  return (
    <PageShell nav name="library-game" back={{ to: "/library", label: "Back to the Library" }}>
      <Notice role="alert">{error}</Notice>
      {game === null ? null : <GameShown game={game} />}
    </PageShell>
  );
}

/** What the page shows of a Game once it has loaded. */
export function GameShown({ game }: { game: LibraryEntry }) {
  const players = playersFact(game.players);
  const plays = playsFact(game.plays);
  return (
    <>
      <h1>{game.title}</h1>
      {/* Straight under the title: on a phone, a long description mustn't push the one thing to do off the screen. */}
      <p className="page-actions">
        <a className="page-button page-button-big" href={hostAddress(game)}>
          Host this Game
        </a>
      </p>
      {game.description === "" ? null : <p className="library-game-description">{game.description}</p>}
      <p className="library-game-maker">
        <span>
          {madeByWords(game)}
          {game.creator === null ? null : (
            <>
              {" "}
              <CreatorName creator={game.creator} />
            </>
          )}
        </span>
        <MadeByLabel madeBy={game.madeBy} />
      </p>
      <ul className="library-game-facts">
        <li>
          <b>{players.count}</b> {players.word}
        </li>
        <li>
          {plays.count === null ? null : <b>{plays.count}</b>} {plays.word}
        </li>
      </ul>
      <p className="library-game-report">
        <ReportProblem game={game} />
      </p>
    </>
  );
}
