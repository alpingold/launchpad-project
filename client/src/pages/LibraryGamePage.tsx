// /library/<id>: one Game's page, by its Game id (an Official game by its name), and Host this Game,
// which opens a Screen offering it, and Report a problem with this Game, which opens an email to the
// owner. Between the site's top bar and its foot the page is drawn in the Game's own Look, filled
// in the way a Match fills it (kit/look-style.ts): its colours, its typeface, its corners. Its
// Votes and its Creator's Avatar each have a place here when they are built.
import { useEffect, useState } from "react";
import "../kit/fonts.css";
import { lookStyle } from "../kit/look-style.js";
import { hostAddress, libraryEntry, madeBy, playersFact, playsFact, type LibraryEntry } from "../library/library-api.js";
import { Notice } from "./Notice.js";
import { PageShell } from "./PageShell.js";
import { MadeByLabel, ReportProblem } from "./site-parts.js";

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
    <PageShell nav name="library-game" back={game === null ? BACK : undefined}>
      <Notice role="alert">{error}</Notice>
      {game === null ? null : <GameShown game={game} />}
    </PageShell>
  );
}

/** The way back. In the site's style until the Game is known, then in the Game's Look with the rest. */
const BACK = { to: "/library", label: "Back to the Library" };

/**
 * The Game, in its own Look. Only the Look's own pairs of colours are used, the ones the Playtest
 * checked can be read: its text on its background and on its surface, and black or white on its
 * accent. Nothing is dimmed, and none of the site's colours come in here.
 */
export function GameShown({ game }: { game: LibraryEntry }) {
  const players = playersFact(game.players);
  const plays = playsFact(game.plays);
  return (
    <div className="library-game-look" style={lookStyle(game.look)}>
      <p className="page-back">
        <a href={BACK.to}>{BACK.label}</a>
      </p>
      <h1>{game.title}</h1>
      {/* Straight under the title: on a phone, a long description mustn't push the one thing to do off the screen. */}
      <p className="page-actions">
        <a className="page-button page-button-big" href={hostAddress(game)}>
          Host this Game
        </a>
      </p>
      {game.description === "" ? null : <p className="library-game-description">{game.description}</p>}
      <p className="library-game-maker">
        <span>{madeBy(game)}</span>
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
    </div>
  );
}
