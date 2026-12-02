// /library: every Official game and every published Game, one row each, with a search box, a "how
// many of you are there?" filter and four sort orders (it opens on most Votes). The whole list comes in one response and is
// searched here (library/shown.ts).
import { MAX_SEATS } from "@boilergames/protocol";
import { useEffect, useMemo, useState } from "react";
import { library, playersFact, playsFact, votesFact, type LibraryEntry } from "../library/library-api.js";
import { howMany, LIBRARY_ORDER, shown, type LibrarySort } from "../library/shown.js";
import { Notice } from "./Notice.js";
import { PageShell } from "./PageShell.js";
import { CreatorName, MadeByLabel } from "./site-parts.js";

const SORTS: readonly { readonly value: LibrarySort; readonly label: string }[] = [
  { value: "votes", label: "Most Votes" },
  { value: "played", label: "Most played" },
  { value: "newest", label: "Newest" },
  { value: "az", label: "A–Z" },
];

export function LibraryPage() {
  const [entries, setEntries] = useState<readonly LibraryEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [people, setPeople] = useState<number | null>(null);
  const [sort, setSort] = useState<LibrarySort>(LIBRARY_ORDER);
  useEffect(() => {
    void library().then((reply) => (reply.ok ? setEntries(reply.value) : setError(reply.error)));
  }, []);
  const games = useMemo(() => (entries === null ? [] : shown(entries, { search, people, sort })), [entries, search, people, sort]);
  const narrowed = search.trim() !== "" || people !== null;

  return (
    <PageShell nav name="library" title="The Library">
      <p className="page-lead">
        {/* How many Games there are; searched or filtered, how many of them match. */}
        {entries === null ? null : <span role="status">{howMany(entries.length, games.length, narrowed)}</span>}
        {narrowed ? null : `${entries === null ? "Every Game you can host" : ""}: the site's own, and the ones Creators have published, which nobody reviews first. Pick one from the Lobby of any Room.`}
        {narrowed && games.length === 0 ? (
          <>
            .{" "}
            <button
              type="button"
              className="page-link"
              onClick={() => {
                setSearch("");
                setPeople(null);
              }}
            >
              Show the whole Library
            </button>
          </>
        ) : null}
      </p>
      <Notice role="alert">{error}</Notice>
      <div className="library-controls">
        <input className="library-search" type="search" aria-label="Search the Library" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search the Library" />
        <label className="library-people">
          <span className="site-label">How many of you are there?</span>
          <select value={people ?? ""} onChange={(e) => setPeople(e.target.value === "" ? null : Number(e.target.value))}>
            <option value="">Any number</option>
            {/* Up to the most Seats a Room holds: nobody can be more people than that. */}
            {Array.from({ length: MAX_SEATS }, (_, index) => index + 1).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <div className="site-sort" role="radiogroup" aria-label="Sort by">
          {SORTS.map((option) => (
            <button key={option.value} type="button" role="radio" aria-checked={sort === option.value} onClick={() => setSort(option.value)}>
              {option.label}
            </button>
          ))}
        </div>
      </div>
      <ul className="library-cards site-rows">
        {games.map((game) => (
          <LibraryRow key={game.id} game={game} />
        ))}
      </ul>
    </PageShell>
  );
}

/**
 * One Game's row: its title, what it is, who made it and how, for how many, its Votes and its
 * counted plays. A title, a description and a Creator's name are a stranger's text: React writes
 * them as text. The Creator's name leads to their Profile, which lists its Games in this same row.
 * (Its Creator's Avatar has its place here when it is built.)
 */
export function LibraryRow({ game }: { game: LibraryEntry }) {
  const players = playersFact(game.players);
  const votes = votesFact(game.votes);
  const plays = playsFact(game.plays);
  return (
    <li className="library-card site-row" aria-label={game.title}>
      <div className="site-row-words">
        <h2>
          <a href={`/library/${encodeURIComponent(game.id)}`}>{game.title}</a>
        </h2>
        {game.description === "" ? null : <p className="library-card-description">{game.description}</p>}
        <p className="site-madeby">
          made by{" "}
          <b>
            <CreatorName creator={game.creator} />
          </b>
        </p>
      </div>
      <p className="site-row-facts">
        <span className="site-fact">
          <b>{players.count}</b> <small>{players.word}</small>
        </span>
        <span className="site-fact site-fact-votes">
          <b>{votes.count}</b> <small>{votes.word}</small>
        </span>
        <span className="site-fact site-fact-plays">
          {plays.count === null ? null : <b>{plays.count}</b>} <small>{plays.word}</small>
        </span>
      </p>
      <MadeByLabel madeBy={game.madeBy} />
    </li>
  );
}
