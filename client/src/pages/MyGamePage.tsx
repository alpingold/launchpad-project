// /my/games/<id>: one of the Creator's Games. Its description, and every Version, newest first, with
// its state: a Version being checked updates by itself; a failed one lists its problems; a ready one
// can be played (Play it opens a Screen on it) and published. Each Version's code can be downloaded,
// and each after the first compared with the one before it (See what changed, creator/Changes.tsx).
// Upload a new Version here.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  myGame,
  publishVersion,
  saveDescription,
  sourcePath,
  STAGE_NAMES,
  TAKEN_DOWN,
  titleOf,
  unpublishGame,
  uploadVersion,
  type Answer,
  type Game,
  type Version,
} from "../creator/creator-api.js";
import { Changes } from "../creator/Changes.js";
import { needsACreator } from "../creator/needs-a-creator.js";
import { UploadBox } from "../creator/UploadBox.js";
import { reviseVersion } from "../maker/maker-api.js";
import { useSiteConfig } from "../site-config.js";
import { Notice } from "./Notice.js";
import { PageShell } from "./PageShell.js";
import { StateLabel } from "./site-parts.js";

/** How often a Version being checked is asked about. */
export const CHECKING_POLL_MS = 2_000;

const BACK = { to: "/my/games", label: "My Games" };

export function MyGamePage({ id }: { id: string }) {
  const [game, setGame] = useState<Game | null>(null);
  const [error, setError] = useState<string | null>(null);
  const aiMaker = useSiteConfig()?.aiMaker ?? false;

  const load = useCallback(async () => {
    const reply = await myGame(id);
    if (needsACreator(reply.status)) return;
    if (reply.ok) {
      setGame(reply.value.game);
      setError(null);
    } else {
      setError(reply.error);
    }
  }, [id]);
  useEffect(() => void load(), [load]);

  // While a Version is being checked, ask again every couple of seconds; stop once all have settled.
  const checking = game?.versions.some((version) => version.state === "checking") ?? false;
  useEffect(() => {
    if (!checking) return;
    const timer = setInterval(() => void load(), CHECKING_POLL_MS);
    return () => clearInterval(timer);
  }, [checking, load]);

  /** Runs a change and shows the Game it comes back with, or why it didn't happen. */
  async function change(done: Promise<Answer<{ game: Game }>>): Promise<void> {
    const reply = await done;
    if (reply.ok) {
      setGame(reply.value.game);
      setError(null);
    } else {
      setError(reply.error);
    }
  }

  if (game === null) {
    return (
      <PageShell nav back={BACK}>
        <Notice role="alert">{error}</Notice>
      </PageShell>
    );
  }
  const published = game.versions.find((version) => version.id === game.publishedVersionId);
  return (
    <PageShell nav name="my-game" back={BACK}>
      <div className="page-head">
        <div>
          <h1>{titleOf(game) ?? "Untitled Game"}</h1>
          <p className="my-game-stands">
            <StateLabel kind={published === undefined ? "dashed" : "filled"}>{published === undefined ? "Not published" : "Published"}</StateLabel>
            <span className="page-quiet">{published === undefined ? "Private to you until you publish a Version." : `Version ${published.number} is what Rooms play: anyone can see it and host it.`}</span>
          </p>
        </div>
        {published === undefined ? null : (
          <p className="page-actions">
            <a className="page-button page-button-quiet" href={`/library/${encodeURIComponent(game.id)}`}>
              Its page in the Library
            </a>
          </p>
        )}
      </div>
      {game.takenDownAt === null ? null : (
        <Notice role="status">
          {TAKEN_DOWN} You can still upload Versions and play them yourself.
        </Notice>
      )}
      <Notice role="alert">{error}</Notice>
      <div className="page-split">
        <section>
          <h2>Versions</h2>
          <ol className="my-versions" reversed>
            {game.versions.map((version) => (
              <VersionLine
                key={version.id}
                gameId={game.id}
                version={version}
                before={
                  // A Revision is compared with the Version it changed; any other with the one before it.
                  version.revisedFrom === undefined || version.revisedFrom === null
                    ? game.versions.find((other) => other.number === version.number - 1)
                    : game.versions.find((other) => other.id === version.revisedFrom)
                }
                published={version.id === game.publishedVersionId}
                mayPublish={game.takenDownAt === null}
                publish={() => void change(publishVersion(game.id, version.id))}
                unpublish={() => void change(unpublishGame(game.id))}
                aiMaker={aiMaker}
              />
            ))}
          </ol>
        </section>
        <div className="page-side">
          <Description game={game} save={(description) => change(saveDescription(game.id, description))} />
          <section className="site-board">
            <h2>Upload a new Version</h2>
            <UploadBox label="Upload this Version" send={(source) => uploadVersion(game.id, source)} onSent={() => void load()} />
          </section>
        </div>
      </div>
    </PageShell>
  );
}

function Description({ game, save }: { game: Game; save: (description: string) => Promise<void> }) {
  const [text, setText] = useState(game.description);
  const [busy, setBusy] = useState(false);
  const descriptionMax = useSiteConfig()?.lengths.descriptionMax;
  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    await save(text);
    setBusy(false);
  }
  return (
    <form className="page-form" onSubmit={(event) => void submit(event)}>
      <label>
        Description
        <textarea rows={4} maxLength={descriptionMax} value={text} onChange={(event) => setText(event.target.value)} />
      </label>
      <p className="page-quiet">Shown on its page in the Library.</p>
      <button className="page-button page-button-small page-button-quiet" type="submit" disabled={busy || text === game.description}>
        Save the description
      </button>
    </form>
  );
}

const STATE_WORDS = { checking: "Being checked…", ready: "Ready", failed: "Failed its check" } as const;

function VersionLine({
  gameId,
  version,
  before,
  published,
  mayPublish,
  publish,
  unpublish,
  aiMaker,
}: {
  gameId: string;
  version: Version;
  /** The Version before it, which See what changed compares it with. */
  before: Version | undefined;
  published: boolean;
  mayPublish: boolean;
  publish: () => void;
  unpublish: () => void;
  /** Whether the site's AI maker is on: then a ready Version can be changed by asking it. */
  aiMaker: boolean;
}) {
  const [comparing, setComparing] = useState(false);
  const [asking, setAsking] = useState(false);
  return (
    // The published Version carries the yellow edge: it is what Rooms play.
    <li className="my-version" data-state={version.state} data-published={published} aria-label={`Version ${version.number}`}>
      <span className="my-version-number" aria-hidden="true">
        {version.number}
      </span>
      <div className="my-version-body">
        <p>
          <strong>Version {version.number}</strong>
          {version.about === null ? null : <> · {version.about.title}</>} · <span>{STATE_WORDS[version.state]}</span>
          {version.madeBy === "generation" ? <span> · made by the AI</span> : null}
          {version.madeBy === "revision" ? <span> · changed by the AI</span> : null}
          {published ? <strong className="my-published"> · Published</strong> : null}
        </p>
        {version.state === "failed" && version.problems !== null ? (
          <ul className="my-problems">
            {version.problems.map((problem, at) => (
              <li key={at}>
                {STAGE_NAMES[problem.stage] ?? problem.stage}
                {problem.line === undefined ? "" : `, line ${problem.line}`}: {problem.message}
              </li>
            ))}
          </ul>
        ) : null}
        <p className="my-version-actions">
          {version.state === "ready" ? (
            <>
              {published ? (
                <button type="button" className="page-button page-button-small page-button-quiet" onClick={unpublish}>
                  Unpublish
                </button>
              ) : mayPublish ? (
                <button type="button" className="page-button page-button-small" onClick={publish}>
                  Publish
                </button>
              ) : null}
              <a className="page-button page-button-small page-button-quiet" href={`/screen?play=${encodeURIComponent(version.id)}`} target="_blank" rel="noopener">
                Play it
              </a>
              {aiMaker ? (
                <button type="button" className="page-button page-button-small page-button-quiet" aria-expanded={asking} onClick={() => setAsking(!asking)}>
                  Ask the AI for a change
                </button>
              ) : null}
            </>
          ) : null}
          <a className="page-button page-button-small page-button-quiet" href={sourcePath(gameId, version.id)} download={`version-${version.number}.ts`}>
            Download the code
          </a>
          {before === undefined ? null : (
            <button type="button" className="page-button page-button-small page-button-quiet" aria-expanded={comparing} onClick={() => setComparing(!comparing)}>
              {comparing ? "Hide what changed" : "See what changed"}
            </button>
          )}
        </p>
        {asking && version.state === "ready" ? <AskForAChange gameId={gameId} versionId={version.id} /> : null}
        {comparing && before !== undefined ? <Changes gameId={gameId} older={before} newer={version} /> : null}
      </div>
    </li>
  );
}

/** A Revision: the Creator says what to change, and follows it on its own page. */
function AskForAChange({ gameId, versionId }: { gameId: string; versionId: string }) {
  const [request, setRequest] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const noteMax = useSiteConfig()?.lengths.noteMax;
  async function ask(event: FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    const reply = await reviseVersion(gameId, versionId, request);
    setBusy(false);
    if (!reply.ok) return setError(reply.error);
    location.assign(`/my/generations/${encodeURIComponent(reply.value.id)}`);
  }
  return (
    <form className="page-form my-ask" onSubmit={(event) => void ask(event)}>
      <label>
        What should change?
        <textarea rows={3} maxLength={noteMax} value={request} onChange={(event) => setRequest(event.target.value)} />
      </label>
      <Notice role="alert">{error}</Notice>
      <button type="submit" className="page-button page-button-small" disabled={busy || request.trim() === ""}>
        {busy ? "Asking…" : "Ask for the change"}
      </button>
    </form>
  );
}
