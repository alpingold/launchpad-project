// The front page: two doors (open a Room on this screen, or join one from a phone), then a shelf
// with the first few Games of the Library. Neither door needs an account; the top of the page says
// who is signed in, for what comes later (making Games).
//
// On a phone the doors swap: a phone is almost always a Player's, so joining comes first, and the
// Host's door says to use the laptop that is plugged into the TV (with a way to go on anyway). Both
// wordings are in the page; pages.css shows the one that fits the window's width.
import { useEffect, useState, type FormEvent } from "react";
import { library, playerCount, type LibraryEntry } from "../library/library-api.js";
import { LIBRARY_ORDER, shown } from "../library/shown.js";
import { Notice } from "./Notice.js";
import { PageShell } from "./PageShell.js";
import { CODE_LETTERS, CodeField, CreatorName, MadeByLabel, SiteNav } from "./site-parts.js";

/** How many Games the shelf shows (pages.css shows one fewer on a phone). */
const SHELF_GAMES = 4;

export function HomePage() {
  return (
    <PageShell name="page-home">
      <SiteNav />
      {/* While the rewrite is under way: the README and its screenshots show the earlier site. Take out when they match again. */}
      <Notice role="note">
        <strong>Under reconstruction.</strong> This site is being rebuilt, so what you see here doesn't match the project's README and screenshots yet.
      </Notice>
      <h1 className="home-pitch">
        Party games on a shared screen, <em>played from your phones.</em>
      </h1>
      <div className="home-doors">
        <section className="home-door home-door-host" aria-label="For the Host">
          <div>
            <p className="home-door-who">For the Host</p>
            <h2>
              Open a Room<span className="site-wide-only"> on this screen</span>
            </h2>
            <p className="site-wide-only">Plug this laptop into the TV or projector first. You get a Room Code for everyone else. No app, no account.</p>
            <p className="site-narrow-only">Do this on the laptop that is plugged into the TV, not on a phone.</p>
          </div>
          <a className="home-door-go" href="/screen">
            <span className="site-wide-only">Open a Room</span>
            <span className="site-narrow-only">Open a Room here anyway</span>
          </a>
        </section>
        <section className="home-door home-door-join" aria-label="On your phone">
          <div>
            <p className="home-door-who">On your phone</p>
            <h2>Join a Room</h2>
            <p>Type the Room Code from the Screen. No account needed.</p>
          </div>
          <JoinDoor />
        </section>
      </div>
      <LibraryShelf />
    </PageShell>
  );
}

/** The Room Code's box on the home page: Join carries the code to the phone's page, which asks for a name. */
function JoinDoor() {
  const [code, setCode] = useState("");
  const ready = code.trim().length === CODE_LETTERS;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (ready) location.assign(`/play?code=${encodeURIComponent(code.trim())}`);
  };
  return (
    <form className="home-join" onSubmit={submit}>
      <CodeField label="Room Code" value={code} onChange={setCode} />
      <button className="page-button" type="submit" disabled={!ready}>
        Join
      </button>
    </form>
  );
}

/** Asks the site for the Library's list. Until it answers, or if it can't, the page just has no shelf. */
function LibraryShelf() {
  const [entries, setEntries] = useState<readonly LibraryEntry[]>([]);
  useEffect(() => {
    void library().then((reply) => {
      if (reply.ok) setEntries(reply.value);
    });
  }, []);
  return <Shelf entries={entries} />;
}

/**
 * The first few Games of the Library's list, in the Library's own order, each with who made it, and
 * a link to the rest that says how many there are. With no Games published, nothing is drawn.
 */
export function Shelf({ entries }: { entries: readonly LibraryEntry[] }) {
  if (entries.length === 0) return null;
  const first = shown(entries, { search: "", people: null, sort: LIBRARY_ORDER }).slice(0, SHELF_GAMES);
  return (
    <section className="home-shelf" aria-label="From the Library">
      <div className="home-shelf-head">
        <h2>From the Library</h2>
        <a href="/library">{entries.length === 1 ? "See the 1 Game in the Library" : `See all ${entries.length} Games in the Library`}</a>
      </div>
      <ul className="home-shelf-cards">
        {first.map((game) => (
          // A Game's title and its Creator's name are a stranger's text: React writes them as text.
          <li key={game.id} className="home-card" aria-label={game.title}>
            <a className="home-card-title" href={`/library/${encodeURIComponent(game.id)}`}>
              {game.title}
            </a>
            <span className="home-card-facts">{playerCount(game.players)}</span>
            <span className="site-madeby">
              made by{" "}
              <b>
                <CreatorName creator={game.creator} avatar={game.creatorAvatar} />
              </b>
            </span>
            <MadeByLabel madeBy={game.madeBy} />
          </li>
        ))}
      </ul>
    </section>
  );
}
