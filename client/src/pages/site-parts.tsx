// Small pieces more than one page of the site draws: the top of a page, a Player's name on its
// strip of tape, the label that says how a Game was made or how a thing stands, and the four boxes
// a Room Code is typed into, and what a page says while it keeps trying to reach its Room. How each
// looks is in pages.css.
import type { CSSProperties, ReactNode } from "react";
import { SignedInLine } from "../account/SignedInLine.js";
import { AvatarDrawn, type Avatar } from "../avatar/Avatar.js";
import { profileAddress, type LibraryEntry } from "../library/library-api.js";
import { seatColour } from "./seat-colour.js";

/**
 * The last line of every page's foot: the site was made for a Purdue student club, so it says it
 * isn't Purdue's own. Its name and its Purdue-only sign-in could make a visitor think it was.
 */
export function NotPurdue() {
  return <p className="site-foot-note">BoilerGames is a student project for Launchpad, a club at Purdue. It isn't an official Purdue University site.</p>;
}

/** A Room Code is four letters. */
export const CODE_LETTERS = 4;

/** What a phone is told wherever it could open a Room: the home page's Host door, and a Game's page. */
export const HOST_ON_THE_LAPTOP = "Do this on the laptop that is plugged into the TV, not on a phone.";

/** The address people write to, forwarded to the owner. */
export const CONTACT = "hello@boilergames.party";

/**
 * Where "Report a problem" leads: an email to the owner, begun in the visitor's own mail program.
 * From a Game's page its subject names the Game, and its first line gives the Game id, since two
 * Games may share a title. The site sends and keeps nothing: the report is the email.
 */
export function reportAddress(game?: Pick<LibraryEntry, "id" | "title">): string {
  const subject = game === undefined ? "A problem on BoilerGames" : `A problem with the Game ${game.title}`;
  const body = game === undefined ? "" : `&body=${encodeURIComponent(`Game id: ${game.id}\n\n`)}`;
  return `mailto:${CONTACT}?subject=${encodeURIComponent(subject)}${body}`;
}

/**
 * "Report a problem", as a link that opens an email, with the address written out after it for a
 * browser that has no mail program.
 */
export function ReportProblem({ game }: { game?: Pick<LibraryEntry, "id" | "title"> }) {
  return (
    <span className="report-problem">
      <a href={reportAddress(game)}>{game === undefined ? "Report a problem" : "Report a problem with this Game"}</a>
      <span>{CONTACT}</span>
    </span>
  );
}

/**
 * Who made a Game: the Creator's Avatar and display name, as a link to their Profile; "BoilerGames",
 * with no Avatar and no link, for an Official game. A name is a stranger's text: React writes it as
 * text. The Avatar says nothing a screen reader needs: the name beside it does.
 */
export function CreatorName({ creator, avatar }: { creator: string | null; avatar?: Avatar | null }) {
  if (creator === null) return <>BoilerGames</>;
  return (
    <a className="site-creator" href={profileAddress(creator)}>
      {avatar === undefined || avatar === null ? null : <AvatarDrawn avatar={avatar} />}
      {creator}
    </a>
  );
}

/** The top of a page:the site's name, the Library, and who is signed in. */
export function SiteNav() {
  return (
    <header className="site-nav">
      <a className="site-wordmark" href="/" aria-label="BoilerGames">
        Boiler<b>Games</b>
      </a>
      <nav className="site-nav-links" aria-label="The site">
        <a className="site-nav-library" href="/library">
          <span className="site-wide-only">Browse the </span>Library
        </a>
        <SignedInLine />
      </nav>
    </header>
  );
}

/**
 * A Player's name on a strip of tape in the colour of their Seat's number (seat-colour.ts); with no
 * number (a Player in the last Match's result who has left the Room), in the site's own accent. The site's own pages
 * only: a Game's View never draws one.
 */
export function NameStrip({ number, name }: { number: number | undefined; name: string }) {
  return (
    <span className="seat-strip" style={number === undefined ? undefined : ({ "--seat": seatColour(number) } as CSSProperties)}>
      {name}
    </span>
  );
}

/** How a Game was made: the site's own, written by an AI for a Creator, or uploaded by one. */
export function MadeByLabel({ madeBy }: { madeBy: LibraryEntry["madeBy"] }) {
  return (
    <span className="site-by" data-made-by={madeBy}>
      {madeBy}
    </span>
  );
}

/**
 * How a thing stands, in the same small label: "Published" (filled), "Not published" (dashed),
 * "Saved". The words say it; the shape only repeats it.
 */
export function StateLabel({ kind, children }: { kind: "filled" | "outlined" | "dashed"; children: ReactNode }) {
  return (
    <span className="site-by" data-kind={kind}>
      {children}
    </span>
  );
}

/**
 * The Room Code's box: four squares, one per letter. One real text box lies over them, unseen, so a
 * phone's keyboard, pasting and a screen reader all work as with any box; the squares show what is
 * in it.
 */
export function CodeField({ id, label, value, onChange }: { id?: string; label?: string; value: string; onChange: (code: string) => void }) {
  return (
    <span className="code-field">
      {Array.from({ length: CODE_LETTERS }, (_, index) => (
        <span key={index} className="code-cell" aria-hidden="true" data-state={index < value.length ? "filled" : index === value.length ? "next" : "empty"}>
          {value[index] ?? ""}
        </span>
      ))}
      <input
        id={id}
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value.toUpperCase())}
        maxLength={CODE_LETTERS}
        autoCapitalize="characters"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        inputMode="text"
      />
    </span>
  );
}

/**
 * The second step of something asked first (removing a Player on the Screen, cancelling a
 * Generation): what it does and the choices, in `children`, then the way back, which is the safe
 * answer and has the focus.
 */
export function ConfirmRow({ label, back, onBack, children }: { label: string; back: string; onBack: () => void; children: ReactNode }) {
  return (
    <div className="site-confirm" role="dialog" aria-label={label}>
      {children}
      <button type="button" className="page-button page-button-small page-button-quiet" autoFocus onClick={onBack}>
        {back}
      </button>
    </div>
  );
}

/**
 * What a page says while it can't reach its Room and keeps trying, under hazard tape: what happened,
 * what to do, Try now, and a quiet way home. A phone that lost its connection, and a Screen whose
 * Room is slow to come. The page around it sets its size (pages.css): the Screen's is read from
 * across a room.
 */
export function TryingAgain({ heading, children, onTryNow }: { heading: string; children: ReactNode; onTryNow: () => void }) {
  return (
    <section className="trying-again" role="status">
      <h1>{heading}</h1>
      <p>{children}</p>
      <button type="button" className="page-button page-button-quiet page-button-big" onClick={onTryNow}>
        Try now
      </button>
      {/* A way out if the Room never comes. No Leave: a leave can't be sent offline, so a phone's
          Seat stays kept and shows as away on the Screen, as when a phone sleeps. */}
      <a className="trying-again-home" href="/">
        Go to the home page
      </a>
    </section>
  );
}
