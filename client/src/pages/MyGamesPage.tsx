// /my/games: the Creator's Games, each with its title, whether it is published and its newest
// Version's state; the Games the site's AI is making or has made for them; and the upload box for a
// new Game. Signed out, it sends you to sign in and back.
import { useEffect, useState } from "react";
import { myGames, uploadGame, type Game, type GameLine } from "../creator/creator-api.js";
import { needsACreator } from "../creator/needs-a-creator.js";
import { UploadBox } from "../creator/UploadBox.js";
import { myGenerations, type Generation } from "../maker/maker-api.js";
import { useSiteConfig } from "../site-config.js";
import { Notice } from "./Notice.js";
import { PageShell } from "./PageShell.js";
import { StateLabel } from "./site-parts.js";

/** A Generation's state, in a word or two, on My Games. */
const MADE: Readonly<Record<Generation["state"], string>> = {
  concept: "the AI is drafting its Concept",
  review: "waiting for you to approve its Concept",
  build: "the AI is writing it",
  playtest: "being checked",
  ready: "made",
  failed: "failed",
  cancelled: "cancelled",
};

const STATES = { checking: "being checked", ready: "ready", failed: "failed its check" } as const;

export function MyGamesPage() {
  const [games, setGames] = useState<readonly GameLine[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [generations, setGenerations] = useState<readonly Generation[] | null>(null);
  // The AI maker's part of the page, only when it is on.
  const config = useSiteConfig();
  const aiMaker = config?.aiMaker ?? false;
  useEffect(() => {
    if (aiMaker) void myGenerations().then((reply) => setGenerations(reply.ok ? reply.value : []));
  }, [aiMaker]);
  useEffect(() => {
    void myGames().then((reply) => {
      if (needsACreator(reply.status)) return;
      if (reply.ok) setGames(reply.value.games);
      else setError(reply.error);
    });
  }, []);

  return (
    <PageShell nav name="my-games-page">
      <div className="page-head">
        <div>
          <h1>My Games</h1>
          <p className="page-lead">A Game is private to you until you publish it.</p>
        </div>
        <p className="page-actions">
          {generations === null ? null : (
            <a className="page-button" href="/make/ai">
              Make a Game with the AI
            </a>
          )}
          <a className={generations === null ? "page-button" : "page-button page-button-quiet"} href="#upload">
            Upload a Game
          </a>
        </p>
      </div>
      <Notice role="alert">{error}</Notice>
      {games === null ? null : games.length === 0 ? (
        <p>You haven't made or uploaded a Game yet.</p>
      ) : (
        <ul className="my-games site-rows">
          {games.map((game) => {
            const address = `/my/games/${encodeURIComponent(game.id)}`;
            return (
              <li key={game.id} className="site-row site-row-mine">
                <a className="site-row-title" href={address}>
                  {game.title ?? "Untitled Game"}
                </a>
                <StateLabel kind={game.published ? "filled" : "dashed"}>{game.published ? "Published" : "Not published"}</StateLabel>
                {game.latest === null ? null : (
                  <span className="site-row-said">
                    Version {game.latest.number}: {STATES[game.latest.state]}
                  </span>
                )}
                <OpenButton href={address} />
              </li>
            );
          })}
        </ul>
      )}
      {generations === null ? null : (
        <section className="page-part" aria-labelledby="made-with-the-ai">
          <h2 id="made-with-the-ai">Made with the AI</h2>
          <p className="page-lead">
            Describe an idea, and the site's AI makes a Game of it with your GenAI Studio key.
          </p>
          <KeyLink />
          {generations.length === 0 ? null : (
            <ul className="my-games site-rows">
              {generations.map((made) => (
                // The one that waits on the Creator carries the yellow edge.
                <li key={made.id} className="site-row site-row-mine" data-waiting={made.state === "review"}>
                  <a className="site-row-title" href={`/my/generations/${encodeURIComponent(made.id)}`}>
                    {made.kind === "revision" ? `A change: ${[...made.idea].slice(0, 40).join("")}` : (made.concept?.title ?? [...made.idea].slice(0, 40).join(""))}
                  </a>
                  <span className="site-row-said">{MADE[made.state]}</span>
                  <OpenButton href={`/my/generations/${encodeURIComponent(made.id)}`} />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <section className="page-part" id="upload">
        <h2>Upload a new Game</h2>
        <p className="page-lead">
          Bring a Game you wrote yourself: one TypeScript file written against the SDK. The site type-checks it and plays it through before you get it.{" "}
          <a href="/make">How to write a Game with any AI, or by hand</a>: the rules, a prompt to copy and the SDK's types.
        </p>
        <UploadBox label="Upload" send={uploadGame} onSent={(sent) => location.assign(`/my/games/${encodeURIComponent((sent as { game: Game }).game.id)}`)} />
      </section>
      {/* With the AI maker off, a saved key can still be seen and deleted: the link is here, on its
          own. Not while the site's config is on its way, so it doesn't jump into "Made with the AI". */}
      {config === undefined || aiMaker ? null : <KeyLink />}
    </PageShell>
  );
}

/** The way to the Creator's GenAI Studio key (/my/genai-key), said quietly. */
function KeyLink() {
  return (
    <p className="page-quiet">
      <a href="/my/genai-key">Your GenAI Studio key</a>, for the site's own AI maker.
    </p>
  );
}

/**
 * A row's way in on a laptop. The row's title is the link, and a tap anywhere on the row follows it;
 * this is the same link drawn as a button, so a screen reader hears it once.
 */
function OpenButton({ href }: { href: string }) {
  return (
    <a className="page-button page-button-small page-button-quiet site-row-open" href={href} aria-hidden="true" tabIndex={-1}>
      Open
    </a>
  );
}
