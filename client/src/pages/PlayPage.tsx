// A phone: join a Room, then the Lobby ("you're in"), then the Controller, then the result.
// PhoneSeat does the work; `Phone` draws whatever its state says.
//
// Once a phone has a Seat, the top of the page is the site's own band and stays put: the Player's
// name on a strip in their Seat's colour (the same one the Screen shows, so they can find
// themselves there), the Room Code, and the line about passwords. Nothing in the band can be
// tapped. Below it, during a Match, everything is the Game's, in the Game's own Look.
import { MAX_NAME_LENGTH, MAX_SEATS, type Room } from "@boilergames/protocol";
import { useEffect, useId, useMemo, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { View } from "../kit/View.js";
import { PhoneSeat, type PhoneState } from "../play/phone-seat.js";
import { summarise } from "./match-result.js";
import { Notice } from "./Notice.js";
import { PageShell } from "./PageShell.js";
import { CODE_LETTERS, CodeField, NameStrip, ReportProblem, SiteNav } from "./site-parts.js";

export function PlayPage() {
  const seat = useMemo(() => new PhoneSeat(), []);
  useEffect(() => seat.begin(), [seat]);
  const state = useSyncExternalStore(
    (listener) => seat.subscribe(listener),
    () => seat.state,
  );
  // /play?code=FWKP: the home page's Join box carries the code here.
  const code = useMemo(() => new URLSearchParams(location.search).get("code") ?? "", []);
  return <Phone state={state} code={code} onJoin={(typed, name) => seat.join(typed, name)} onAct={(action) => seat.act(action)} onLeave={() => seat.leave()} onTryNow={() => seat.tryNow()} />;
}

export function Phone({
  state,
  code = "",
  onJoin,
  onAct,
  onLeave,
  onTryNow,
}: {
  state: PhoneState;
  /** A Room Code to start the join form with. */
  code?: string;
  onJoin: (code: string, name: string) => void;
  onAct: (action: unknown) => void;
  onLeave: () => void;
  onTryNow: () => void;
}) {
  const names = useMemo(() => new Map((state.room?.seats ?? []).map((s) => [s.id, s.name])), [state.room]);
  // What the Player has typed belongs to the page, not the form: the form is gone while joining,
  // and when it comes back (a refused code, leaving, a closed Room) the code and name are still in it.
  const [typed, setTyped] = useState(() => ({ code: code.toUpperCase().slice(0, CODE_LETTERS), name: "" }));

  if (state.phase === "gone") {
    return (
      <PageShell name="play-form" foot="close">
        <SiteNav />
        <h1>This Seat is open somewhere else</h1>
        <Notice>{state.notice}</Notice>
        <p>This page has stopped.</p>
        <a className="page-button page-button-quiet" href="/">
          Go to the home page
        </a>
      </PageShell>
    );
  }
  if (state.phase === "form") {
    return (
      <PageShell name="play-form" foot="close">
        <SiteNav />
        <JoinForm typed={typed} onType={setTyped} onJoin={onJoin} />
        <Notice>{state.notice}</Notice>
      </PageShell>
    );
  }
  const room = state.room;
  if (state.phase === "joining" || room === null || state.seatId === null) return <PageShell foot="none">Joining…</PageShell>;
  const me = room.seats.find((s) => s.id === state.seatId);
  const away = room.screenConnected ? null : <Notice>Waiting for the Screen…</Notice>;
  const notice = <Notice>{state.notice}</Notice>;
  const playing = room.match !== null && state.view !== null;

  return (
    <main className="play-seat">
      <header className="play-top">
        <div className="play-who">
          <NameStrip number={me?.number} name={me?.name ?? "You"} />
          <span className="play-room">
            Room <b>{room.code}</b>
          </span>
        </div>
        <p className="play-safe">BoilerGames never asks for a password or an email address inside a Game.</p>
      </header>
      {state.online ? null : (
        <section className="play-area play-lost" role="status">
          <h1>Lost the connection</h1>
          <p>Trying again every few seconds. Your Seat is kept, so stay on this page.</p>
          <span className="play-spacer" />
          <button type="button" className="page-button page-button-quiet page-button-big" onClick={onTryNow}>
            Try now
          </button>
          {/* A way out if the connection never comes back. No Leave: a leave can't be sent offline,
              so the Seat stays kept and shows as away on the Screen, as when a phone sleeps. */}
          <a className="play-lost-home" href="/">
            Go to the home page
          </a>
        </section>
      )}
      {room.match !== null && state.view !== null ? (
        // While the connection is lost the Controller is hidden, not taken away: a tap couldn't be
        // sent, and what the Player had typed is still there when the connection is back.
        <div className="play-match" hidden={!state.online}>
          {away}
          {notice}
          <View kind="controller" view={state.view} look={room.match.look} names={names} timerEndsAt={state.timerEndsAt} onAction={onAct} />
        </div>
      ) : null}
      {playing || !state.online ? null : (
        <section className="play-area play-lobby">
          {away}
          {notice}
          <PhoneLobby room={room} seatId={state.seatId} number={me?.number} name={me?.name ?? "You"} names={names} />
          <button type="button" className="page-button page-button-quiet" onClick={onLeave}>
            Leave the Room
          </button>
          <footer className="site-foot site-foot-close">
            <a href="/privacy">Privacy</a>
            <ReportProblem />
          </footer>
        </section>
      )}
    </main>
  );
}

/** One line of the phone's Lobby: what it is, and its value. */
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p className="play-fact">
      <span>{label}</span> <b>{children}</b>
    </p>
  );
}

/**
 * What a seated phone shows when it has no Controller: a latecomer's wait while a Match is on, the
 * last Match's result with this Player's own score and place, or "You're in".
 */
function PhoneLobby({ room, seatId, number, name, names }: { room: Room; seatId: string; number: number | undefined; name: string; names: ReadonlyMap<string, string> }) {
  const players = (
    <Fact label="Players">
      {room.seats.length} of {MAX_SEATS} Seats
    </Fact>
  );
  const seat = number === undefined ? null : <Fact label="Your Seat">{number}</Fact>;
  // The Game the Host has picked on the Screen and not started yet, once there is one.
  const chosen = room.chosen === null ? null : <Fact label="Chosen">{room.chosen}</Fact>;
  if (room.match !== null) {
    return (
      <>
        <p className="play-big-strip">
          <NameStrip number={number} name={name} />
        </p>
        <h1>You have a Seat</h1>
        <p className="play-words">A Match of {room.match.title} is on. You play from the next Match. Watch the Screen until then.</p>
        <span className="play-spacer" />
        <Fact label="Playing now">{room.match.title}</Fact>
        {seat}
      </>
    );
  }
  if (room.lastMatch !== null) {
    const summary = summarise(room.lastMatch, names);
    const mine = summary.standings.find((standing) => standing.id === seatId);
    return (
      <>
        {summary.wonLine === null ? <h1>{summary.headline}</h1> : <p className="site-label">{summary.headline}</p>}
        {summary.wonLine === null ? null : <h1>{summary.wonLine}</h1>}
        <p className="play-words">{summary.standings.length === 0 ? "The Host can start another Match." : "The scores are on the Screen. The Host can start another Match."}</p>
        <span className="play-spacer" />
        {mine === undefined ? null : (
          <>
            <Fact label="Your score">{mine.score}</Fact>
            <Fact label="Your place">
              {mine.place} of {summary.standings.length}
            </Fact>
          </>
        )}
        {chosen}
        {players}
        {seat}
      </>
    );
  }
  return (
    <>
      <p className="play-big-strip">
        <NameStrip number={number} name={name} />
      </p>
      <h1>You're in</h1>
      <p className="play-words">Look for your name on the Screen. {room.chosen === null ? "The Host is picking a Game." : "The Host can start the Game when everyone is in."}</p>
      <span className="play-spacer" />
      {chosen}
      {players}
      {seat}
    </>
  );
}

interface Typed {
  readonly code: string;
  readonly name: string;
}

function JoinForm({ typed, onType, onJoin }: { typed: Typed; onType: (typed: Typed) => void; onJoin: (code: string, name: string) => void }) {
  const { code, name } = typed;
  const codeId = useId();
  const nameId = useId();
  const ready = code.trim().length === CODE_LETTERS && name.trim() !== "";
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (ready) onJoin(code, name);
  };
  return (
    <form className="play-join" onSubmit={submit}>
      <h1>Join a Room</h1>
      <div className="play-field">
        <label className="site-label" htmlFor={codeId}>
          Room Code, from the Screen
        </label>
        <CodeField id={codeId} value={code} onChange={(changed) => onType({ code: changed, name })} />
      </div>
      <div className="play-field">
        <label className="site-label" htmlFor={nameId}>
          Your name
        </label>
        {/* Written the way it will appear on the Screen. */}
        <input id={nameId} className="play-name" value={name} onChange={(e) => onType({ code, name: e.target.value })} maxLength={MAX_NAME_LENGTH} autoComplete="nickname" aria-describedby={`${nameId}-hint`} />
        <p id={`${nameId}-hint`} className="page-quiet">
          Everyone in the room will see it on the Screen.
        </p>
      </div>
      <button className="page-button page-button-big" type="submit" disabled={!ready}>
        Join
      </button>
    </form>
  );
}
