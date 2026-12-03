// The Screen: the Lobby (the Room Code, the Seats, the Games), the Match (the Game's Screen View,
// filling the page under the site's one thin band), and the last Match's result. ScreenRoom does the
// work; this draws its state.
import { MAX_SEATS, type MatchResult, type Room } from "@boilergames/protocol";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { withDefaults } from "@boilergames/sdk/v1/check";
import { View } from "../kit/View.js";
import { ScreenStage } from "../screen/ScreenStage.js";
import { ScreenRoom, type GameListing } from "../screen/screen-room.js";
import { summarise } from "./match-result.js";
import { PageShell } from "./PageShell.js";
import { Notice } from "./Notice.js";
import { MadeByLabel, NameStrip } from "./site-parts.js";

export function ScreenPage() {
  const frames = useRef<HTMLDivElement>(null);
  const [screen, setScreen] = useState<ScreenRoom | null>(null);
  useEffect(() => {
    if (frames.current === null) return;
    // /screen?play=<Version id>: a Creator trying out one of their Versions (Play it).
    const created = new ScreenRoom(frames.current, { play: new URLSearchParams(location.search).get("play") });
    setScreen(created);
    void created.begin();
    // Development runs this effect twice: without this, the first run would open a Room of its own.
    return () => created.close();
  }, []);
  return (
    <>
      {/* The Game frame's hidden iframe goes here. */}
      <div ref={frames} hidden />
      {screen === null ? null : <ScreenContent screen={screen} />}
    </>
  );
}

function ScreenContent({ screen }: { screen: ScreenRoom }) {
  const state = useSyncExternalStore(
    (listener) => screen.subscribe(listener),
    () => screen.state,
  );
  const names = useMemo(() => new Map((state.room?.seats ?? []).map((s) => [s.id, s.name])), [state.room]);

  if (state.phase === "gone") {
    return (
      <PageShell name="screen-stopped" foot="none">
        <h1>This Room is gone</h1>
        <Notice>{state.gone}</Notice>
        <div className="page-actions">
          <button className="page-button" type="button" onClick={() => screen.openNewRoom()}>
            Open a new Room
          </button>
          <a href="/">Go to the home page</a>
        </div>
      </PageShell>
    );
  }
  if (state.cantOpen !== null) {
    return (
      <PageShell name="screen-stopped" foot="none">
        <p className="site-label">No Room was opened</p>
        <h1>Can't open a Room right now</h1>
        <Notice>{state.cantOpen}</Notice>
        <div className="page-actions">
          <button className="page-button" type="button" onClick={() => void screen.begin()}>
            Try again
          </button>
          <a href="/">Go to the home page</a>
        </div>
      </PageShell>
    );
  }
  if (state.room === null) return <Opening stillTrying={state.stillTrying} notice={state.notice} onTryNow={() => screen.tryNow()} />;

  if (state.phase === "match" && state.match !== null) {
    const count = state.room.seats.length;
    return (
      <main className="screen-match">
        {/* The site's one band during a Match: the Room Code for latecomers, and the Host's buttons.
            Everything below it is the Game's, in its own Look; no Seat colours here. */}
        <div className="screen-match-bar">
          <span>
            Room Code <strong>{state.room.code}</strong>
          </span>
          <span>{location.host}</span>
          {state.online ? null : <span>Reconnecting…</span>}
          <span className="screen-match-bar-gap" />
          <span>
            {state.match.title}, {count} {count === 1 ? "Player" : "Players"}
          </span>
          <RemoveDuringMatch room={state.room} screen={screen} />
          <button type="button" className="page-button page-button-small page-button-quiet" onClick={() => screen.stopMatch()}>
            Stop
          </button>
        </div>
        {state.match.view === null ? (
          <p className="page">Starting {state.match.title}…</p>
        ) : (
          <ScreenStage background={withDefaults(state.match.look).colors.background}>
            <View kind="screen" view={state.match.view} look={state.match.look} names={names} timerEndsAt={state.match.timerEndsAt} />
          </ScreenStage>
        )}
      </main>
    );
  }
  return (
    <Lobby
      room={state.room}
      games={state.games}
      trying={state.trying}
      chosenId={state.chosenId}
      notice={state.notice}
      online={state.online}
      host={location.host}
      onChoose={(gameId) => screen.choose(gameId)}
      onStart={(gameId) => void screen.startMatch(gameId)}
      onRemove={(seatId) => screen.removeSeat(seatId)}
    />
  );
}

/**
 * The Screen before its Room has opened. If the Room is slow to come (the site answered, but the
 * Room's socket hasn't opened), it says it is still trying, in the shape and words of a phone's
 * lost-connection notice, with Try now and a way home. It stays a waiting page: it is still trying.
 */
export function Opening({ stillTrying, notice, onTryNow }: { stillTrying: boolean; notice: string | null; onTryNow: () => void }) {
  return (
    <PageShell name="screen-opening" foot="none">
      <p>Opening a Room…</p>
      <Notice>{notice}</Notice>
      {stillTrying ? (
        <section className="play-area play-lost" role="status">
          <h1>Can't reach the Room yet</h1>
          <p>Trying again every few seconds. Check this device's connection to the internet, then press Try now.</p>
          <span className="play-spacer" />
          <button type="button" className="page-button page-button-quiet page-button-big" onClick={onTryNow}>
            Try now
          </button>
          <a className="play-lost-home" href="/">
            Go to the home page
          </a>
        </section>
      ) : null}
    </PageShell>
  );
}

/** Whether `count` Players fit a Game, and what the Lobby says about it. */
export function needs(players: GameListing["players"], count: number): { fits: boolean; line: string; more: string | null } {
  const { min, max } = players;
  if (count < min) return { fits: false, line: `Needs ${min} Players.`, more: `${min - count} more to start.` };
  if (count > max) return { fits: false, line: `Takes at most ${max} Players.`, more: `${count - max} too many.` };
  return { fits: true, line: `Takes ${min === max ? min : `${min} to ${max}`} Players. ${count} ${count === 1 ? "is" : "are"} here.`, more: null };
}

export function Lobby({
  room,
  games,
  trying,
  chosenId,
  notice,
  online,
  host,
  onChoose,
  onStart,
  onRemove,
}: {
  room: Room;
  games: readonly GameListing[];
  trying: GameListing | null;
  /** The Game the Start button starts, by its id; null until one is picked. */
  chosenId: string | null;
  notice: string | null;
  online: boolean;
  /** The site's address, as a Player types it. */
  host: string;
  onChoose: (gameId: string) => void;
  onStart: (gameId: string) => void;
  onRemove: (seatId: string) => void;
}) {
  const names = useMemo(() => new Map(room.seats.map((s) => [s.id, s.name])), [room.seats]);
  const count = room.seats.length;
  // A Game in the site's list (an Official game, or a published Game's current Version) is anyone's
  // to host. Anything else was opened by its Creator (Play it), who alone may play it: it goes first.
  const tryingIsPublic = trying !== null && games.some((game) => game.id === trying.id);
  const offered = trying === null || tryingIsPublic ? games : [trying, ...games];
  const chosen = offered.find((game) => game.id === chosenId) ?? null;
  const tryingOut = chosen !== null && chosen === trying && !tryingIsPublic;
  const need = chosen === null ? null : needs(chosen.players, count);
  const result = room.lastMatch;
  return (
    <PageShell name="screen-lobby" foot="close" homeInFoot>
      <div className="screen-lobby-sides" data-result={result !== null}>
        <div className="screen-side">
          <header className="screen-code">
            <p className="site-label">Room Code</p>
            <p className="screen-code-letters" aria-label="Room Code">
              {room.code}
            </p>
            <p className="screen-howto">
              On your phone, go to <b>{host}</b>
            </p>
          </header>
          {online ? null : <Notice>Reconnecting…</Notice>}
          <Notice>{notice}</Notice>
          {result === null ? null : <LastMatch result={result} names={names} seats={room.seats} />}
          <section className="screen-players" aria-label="Players">
            <div className="screen-seat-head">
              <h2 className="site-label">Players</h2>
              <p className="screen-count">
                {count} <i>/ {MAX_SEATS} Seats</i>
              </p>
            </div>
            <ul className="screen-seats">
              {room.seats.map((seat) => (
                <li key={seat.id} className="screen-seat" data-connected={seat.connected}>
                  {seat.connected ? null : <small>away</small>}
                  <NameStrip number={seat.number} name={seat.name} />
                  <button type="button" className="screen-seat-remove" onClick={() => onRemove(seat.id)} aria-label={`Remove ${seat.name}`}>
                    <svg viewBox="0 0 12 12" aria-hidden="true">
                      <path d="M2 2l8 8M10 2l-8 8" />
                    </svg>
                  </button>
                </li>
              ))}
              {/* The Seats nobody has taken yet: only drawn, nothing to read or press. */}
              {Array.from({ length: Math.max(0, MAX_SEATS - count) }, (_, index) => (
                <li key={`empty-${index}`} className="screen-seat-empty" aria-hidden="true" />
              ))}
            </ul>
          </section>
        </div>
        <div className="screen-side screen-side-games">
          <section className="screen-pick" aria-label="Pick a Game">
            <h2 className="site-label">Pick a Game</h2>
            <ul className="screen-games">
              {offered.map((game) => (
                <GameChoice key={game.id} game={game} chosen={game === chosen} onChoose={onChoose} />
              ))}
            </ul>
          </section>
          {/* Named by what it holds, so a screen reader (and a test) can tell a Creator's own
              unpublished Version from a Game anyone may host. */}
          <section className="screen-chosen" aria-label={tryingOut ? "Trying out" : "Chosen"}>
            <h2 className="site-label">{tryingOut ? "Trying out" : "Chosen"}</h2>
            <div className="screen-chosen-row">
              {chosen === null || need === null ? (
                <div>
                  <p className="screen-need">Pick a Game from the list.</p>
                </div>
              ) : (
                <div>
                  <p className="screen-chosen-name">{chosen.title}</p>
                  {/* Cut to a few lines if long (pages.css): the Lobby must still fit the Screen. */}
                  {chosen.description === undefined || chosen.description === "" ? null : <p className="screen-chosen-about">{chosen.description}</p>}
                  <p className="screen-need">
                    {need.line} {need.more === null ? null : <b>{need.more}</b>}
                  </p>
                  {tryingOut ? <p className="screen-need">Your Version, which only you can play until you publish it.</p> : null}
                </div>
              )}
              {chosen === null || need === null ? (
                <button type="button" className="screen-start" disabled>
                  Start
                </button>
              ) : (
                <button type="button" className="screen-start" aria-label={`Start ${chosen.title}`} disabled={!need.fits} onClick={() => onStart(chosen.id)}>
                  Start
                </button>
              )}
            </div>
          </section>
        </div>
      </div>
    </PageShell>
  );
}

/**
 * One Game the Host can pick. It says who made it and how: an uploaded or AI-made Game's code was
 * written by a stranger, so the room should know before it is started.
 */
function GameChoice({ game, chosen, onChoose }: { game: GameListing; chosen: boolean; onChoose: (gameId: string) => void }) {
  const { min, max } = game.players;
  return (
    <li data-chosen={chosen}>
      <button type="button" className="screen-game" aria-pressed={chosen} aria-label={`Choose ${game.title}`} onClick={() => onChoose(game.id)}>
        <span className="screen-game-words">
          <span className="screen-game-title">{game.title}</span> <span className="screen-game-maker">made by {game.creator ?? "BoilerGames"}</span>
        </span>{" "}
        <span className="screen-game-players">{min === max ? min : `${min}–${max}`}</span> <MadeByLabel madeBy={game.madeBy ?? (game.uploaded === true ? "Uploaded" : "Official")} />
      </button>
    </li>
  );
}

/**
 * The Host's way to remove a Player mid-Match: pick the Player, then confirm with their name on the
 * button. The Game hears it as that Player leaving, like any other leave.
 */
function RemoveDuringMatch({ room, screen }: { room: Room; screen: ScreenRoom }) {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<{ id: string; name: string } | null>(null);
  const close = () => {
    setOpen(false);
    setChosen(null);
  };
  if (!open) {
    return (
      <button type="button" className="page-button page-button-small page-button-quiet" onClick={() => setOpen(true)} disabled={room.seats.length === 0}>
        Remove a Player…
      </button>
    );
  }
  return (
    <div className="screen-remove" role="dialog" aria-label="Remove a Player">
      {chosen === null ? (
        <>
          <span>Remove which Player?</span>
          {room.seats.map((seat) => (
            <button key={seat.id} type="button" className="page-button page-button-small page-button-quiet" onClick={() => setChosen({ id: seat.id, name: seat.name })}>
              {seat.name}
            </button>
          ))}
        </>
      ) : (
        <>
          <span>Remove {chosen.name} from the Room? Their phone is told, and the Game carries on without them.</span>
          <button
            type="button"
            className="page-button page-button-small"
            onClick={() => {
              screen.removeSeat(chosen.id);
              close();
            }}
          >
            Remove {chosen.name}
          </button>
        </>
      )}
      <button type="button" className="page-button page-button-small page-button-quiet" onClick={close}>
        Cancel
      </button>
    </div>
  );
}

/** How the last Match ended: who won, and every score, each Player on their Seat's colour. */
function LastMatch({ result, names, seats }: { result: MatchResult; names: ReadonlyMap<string, string>; seats: Room["seats"] }) {
  const summary = summarise(result, names);
  const numberOf = (seatId: string) => seats.find((seat) => seat.id === seatId)?.number;
  return (
    <section className="screen-result">
      <h2 className="site-label">{summary.headline}</h2>
      {summary.winners.length === 0 ? null : (
        <p className="screen-won">
          {summary.winners.map((winner) => (
            <NameStrip key={winner.id} number={numberOf(winner.id)} name={winner.name} />
          ))}{" "}
          {summary.winners.length === 1 ? "wins" : "win"}
        </p>
      )}
      {summary.standings.length === 0 ? null : (
        <>
          <p className="site-label">Scores</p>
          <ol className="screen-scores">
            {summary.standings.map((standing) => (
              <li key={standing.id}>
                <span className="screen-place">{standing.place}</span> <NameStrip number={numberOf(standing.id)} name={standing.name} /> <span className="screen-points">{standing.score}</span>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
