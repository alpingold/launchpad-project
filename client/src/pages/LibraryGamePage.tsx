// /library/<id>: one Game's page, by its Game id (an Official game by its name): Host this Game,
// which opens a Screen offering it, its Votes with the button that gives or takes back the
// visitor's own, and Report a problem with this Game, which opens an email to the owner. In the
// site's own style for now: wearing the Game's Look and its Creator's Avatar each have a place here
// when they are built.
import { useEffect, useState, type ReactNode } from "react";
import { giveVote, hostAddress, libraryEntry, madeBy, playersFact, playsFact, takeBackVote, votesFact, yourVote, type LibraryEntry, type YourVote } from "../library/library-api.js";
import { Notice } from "./Notice.js";
import { PageShell } from "./PageShell.js";
import { MadeByLabel, ReportProblem } from "./site-parts.js";

export function LibraryGamePage({ id }: { id: string }) {
  const [game, setGame] = useState<LibraryEntry | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Where the visitor's own Vote stands; null until the site has said (or if it couldn't be asked).
  const [yours, setYours] = useState<YourVote | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void libraryEntry(id).then((reply) => {
      if (reply.ok) setGame(reply.value);
      else setError(reply.status === 404 ? "There's no such Game in the Library. It may have been unpublished." : reply.error);
    });
    void yourVote(id).then((reply) => {
      if (reply.ok) setYours(reply.value.yours);
    });
  }, [id]);

  /** Gives the Vote or takes it back; the site answers with the Game's Votes now. */
  const change = (ask: typeof giveVote) => () => {
    setBusy(true);
    setError(null);
    void ask(id).then((reply) => {
      setBusy(false);
      if (!reply.ok) return setError(reply.error);
      setYours(reply.value.yours);
      setGame((shown) => (shown === null ? shown : { ...shown, votes: reply.value.votes }));
    });
  };

  return (
    <PageShell nav name="library-game" back={{ to: "/library", label: "Back to the Library" }}>
      <Notice role="alert">{error}</Notice>
      {game === null ? null : (
        <GameShown game={game}>
          <VoteLine gameId={game.id} yours={yours} busy={busy} onGive={change(giveVote)} onTakeBack={change(takeBackVote)} />
        </GameShown>
      )}
    </PageShell>
  );
}

/** What the page shows of a Game once it has loaded. `children` is the Vote button's line, under the facts. */
export function GameShown({ game, children }: { game: LibraryEntry; children?: ReactNode }) {
  const players = playersFact(game.players);
  const votes = votesFact(game.votes);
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
        <span>{madeBy(game)}</span>
        <MadeByLabel madeBy={game.madeBy} />
      </p>
      <ul className="library-game-facts">
        <li>
          <b>{players.count}</b> {players.word}
        </li>
        <li>
          <b>{votes.count}</b> {votes.word}
        </li>
        <li>
          {plays.count === null ? null : <b>{plays.count}</b>} {plays.word}
        </li>
      </ul>
      {children}
      <p className="library-game-report">
        <ReportProblem game={game} />
      </p>
    </>
  );
}

/**
 * The Vote button, in the one of its four states the visitor is in: give it, take it back, sign in
 * first, or (the Creator's own Game) no button. There is no vote against a Game, so there is only
 * ever one button. Nothing is drawn until the site has said which state it is.
 */
export function VoteLine({ gameId, yours, busy, onGive, onTakeBack }: { gameId: string; yours: YourVote | null; busy: boolean; onGive: () => void; onTakeBack: () => void }) {
  if (yours === null) return null;
  if (yours === "own") {
    return (
      <p className="library-vote">
        <small>This is your Game, so you can't Vote for it.</small>
      </p>
    );
  }
  if (yours === "signed-out") {
    return (
      <p className="library-vote">
        {/* Signing in comes back to this page (account/after-sign-in.ts). */}
        <a className="page-button page-button-quiet" href={`/sign-in?next=${encodeURIComponent(`/library/${gameId}`)}`}>
          Sign in to Vote
        </a>
        <small>Playing needs no account. Voting does.</small>
      </p>
    );
  }
  const given = yours === "given";
  return (
    <p className="library-vote">
      {/* Given, the button turns dark and takes the Vote back. */}
      <button type="button" className="page-button library-vote-button" aria-pressed={given} disabled={busy} onClick={given ? onTakeBack : onGive}>
        {given ? "Take back your Vote" : "Give it your Vote"}
      </button>
      <small role="status">{given ? "You voted for this Game." : "One Vote for each Game. You can take it back."}</small>
    </p>
  );
}
