// /my/generations/<id>: one Generation. Its Track: where it is, whether it waits on the AI, on the
// Creator, or failed and why (one line, and four marks on a line of tape: maker/track.ts), and each
// step with the problems it found, each shown once. Cancelling asks first; a failed or cancelled
// Generation offers to try its idea again (on the AI maker, /make/ai?from=<id>). While the AI works, the page
// asks again every few seconds; otherwise not. In review, the Concept to read, change, send back for
// a new draft with a note, or approve.
import { MAX_SEATS } from "@boilergames/protocol";
import { useEffect, useState, type FormEvent } from "react";
import { needsACreator } from "../creator/needs-a-creator.js";
import {
  approve,
  cancelGeneration,
  editConcept,
  generation as fetchGeneration,
  redraft,
  working,
  type Concept,
  type Generation,
  type Step,
} from "../maker/maker-api.js";
import { stepLines, trackMarks } from "../maker/track.js";
import { useSiteConfig } from "../site-config.js";
import { Notice } from "./Notice.js";
import { PageShell } from "./PageShell.js";

const BACK = { to: "/my/games", label: "My Games" };

/** How often the page asks again while the AI works. */
const POLL_MS = 3_000;

const KINDS: Readonly<Record<Step["kind"], string>> = {
  concept: "Drafting the Concept",
  build: "Writing the Game",
  typeFix: "Fixing the Game's code",
  playtest: "Checking the Game",
};

const OUTCOMES: Readonly<Record<string, string>> = {
  valid: "a usable Concept",
  invalid: "not usable",
  answered: "written",
  noCode: "the answer had no code",
  cutOff: "the answer was too long, and was cut off",
  passed: "passed",
  problems: "found problems",
  checkFailed: "the check itself failed",
  interrupted: "cut short",
  rateLimited: "GenAI Studio was busy",
  unavailable: "GenAI Studio couldn't be reached",
  timedOut: "GenAI Studio took too long to answer",
  keyRejected: "GenAI Studio refused the key",
};

const at = (seconds: number) => new Date(seconds * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** One line on where it is, and who it waits on. */
function whereItIs(generation: Generation): string {
  const line = generation.place !== null && generation.place > 0 ? ` It is number ${generation.place} in the line.` : "";
  const waiting =
    generation.waiting === null ? "" : ` GenAI Studio is ${generation.waiting.why === "rateLimited" ? "busy" : "not answering"}: the AI tries again at ${at(generation.waiting.until)}.`;
  switch (generation.state) {
    case "concept":
      return `Waiting on the AI: it is drafting the Concept.${line}${waiting}`;
    case "review":
      return "Waiting on you: read the Concept, change it if you like, and approve it.";
    case "build":
      return `Waiting on the AI: it is writing the Game (Build ${generation.builds}).${line}${waiting}`;
    case "playtest":
      return `Waiting on the site: it is checking the Game (Build ${generation.builds}).${line}`;
    case "ready":
      return "Ready: the Game passed its check.";
    case "failed":
      return `Failed. ${generation.reason ?? ""}`;
    case "cancelled":
      return `Cancelled. ${generation.reason ?? ""}`;
  }
}

export function GenerationPage({ id }: { id: string }) {
  const [shown, setShown] = useState<Generation | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** What the page last said about a change the Creator made, shown only while it is in the state it was said in. */
  const [said, setSaid] = useState<{ readonly text: string; readonly state: Generation["state"] } | null>(null);
  const [busy, setBusy] = useState(false);

  const polling = shown !== null && working(shown.state);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function load(): Promise<void> {
      const reply = await fetchGeneration(id);
      if (stopped || needsACreator(reply.status)) return;
      if (!reply.ok) {
        setError(reply.error);
        // A request that failed (the site restarting, say) is tried again while the AI works.
        if (polling) timer = setTimeout(() => void load(), POLL_MS);
        return;
      }
      setShown(reply.value);
      if (working(reply.value.state)) timer = setTimeout(() => void load(), POLL_MS);
    }
    void load();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
    // Asked again when a change sets the Generation working again (approve, redraft).
  }, [id, polling]);

  async function act(action: () => ReturnType<typeof approve>, done: string): Promise<void> {
    setBusy(true);
    const reply = await action();
    setBusy(false);
    if (!reply.ok) return setError(reply.error);
    setError(null);
    setSaid({ text: done, state: reply.value.state });
    setShown(reply.value);
  }

  if (shown === null) {
    return (
      <PageShell nav back={BACK}>
        {error === null ? <p>Loading…</p> : <Notice role="alert">{error}</Notice>}
      </PageShell>
    );
  }
  const over = shown.state === "ready" || shown.state === "failed" || shown.state === "cancelled";
  return (
    <PageShell nav name="generation" back={BACK}>
      <div>
        <p className="site-label">{shown.kind === "revision" ? "Revision" : "Generation"}</p>
        <h1>{shown.kind === "revision" ? "A change to your Game" : (shown.concept?.title ?? "A new Game")}</h1>
      </div>
      <WhereItIs generation={shown} />
      <ol className="site-track" aria-label="Its Track">
        {trackMarks(shown).map((mark) => (
          <li key={mark.stage} data-mark={mark.mark}>
            <b>{mark.name}</b>
            <span>{mark.says}</span>
          </li>
        ))}
      </ol>
      {/* In review, why a new draft the Creator asked for didn't come. */}
      {shown.state === "review" ? <Notice>{shown.reason}</Notice> : null}
      {shown.state === "ready" && shown.gameId !== null ? (
        <p className="page-actions">
          <a className="page-button" href={`/my/games/${encodeURIComponent(shown.gameId)}`}>
            Go to the Game
          </a>
          <span className="page-quiet">{shown.kind === "revision" ? "Its new Version isn't published. Play it, and publish it when you like." : "Play it, and publish it when you like."}</span>
        </p>
      ) : null}
      {/* Only the Generation's id goes in the address: the AI maker reads the idea from the site. A Revision's request isn't an idea for a new Game. */}
      {(shown.state === "failed" || shown.state === "cancelled") && shown.kind === "generation" ? (
        <p className="page-actions">
          <a className="page-button" href={`/make/ai?from=${encodeURIComponent(shown.id)}`}>
            Try again with this idea
          </a>
          <span className="page-quiet">Your idea goes back in the box, to change if you like. Nothing starts until you press Draft a Concept.</span>
        </p>
      ) : null}
      <Notice role="alert">{error}</Notice>
      {said === null || said.state !== shown.state ? null : <p className="page-quiet">{said.text}</p>}
      <section className="site-board">
        <h2 className="site-label">{shown.kind === "revision" ? "What you asked for" : "Your idea"}</h2>
        <p className="generation-idea">{shown.idea}</p>
      </section>
      {shown.state === "review" && shown.concept !== null ? (
        <ConceptReview
          key={shown.updatedAt}
          concept={shown.concept}
          asksLeft={shown.asksLeft}
          canRedraft={shown.canRedraft}
          busy={busy}
          onSave={(concept) => void act(() => editConcept(id, concept), "Your changes are saved.")}
          onApprove={(concept) => void act(() => approve(id, concept), "Approved: the AI writes the Game now.")}
          onRedraft={(note, concept) => void act(() => redraft(id, note, concept), "Sent back: the AI drafts it again.")}
        />
      ) : null}
      {over ? null : <CancelAsksFirst kind={shown.kind} busy={busy} onCancel={() => void act(() => cancelGeneration(id), "Cancelled.")} />}
      <Track steps={shown.steps ?? []} />
    </PageShell>
  );
}

/** How each state's diamond is drawn: hollow while the AI works, solid when it waits on the Creator or is ready, hazard for failed, grey for cancelled. */
const PIPS: Readonly<Record<Generation["state"], "ai" | "you" | "failed" | "ended">> = {
  concept: "ai",
  build: "ai",
  playtest: "ai",
  review: "you",
  ready: "you",
  failed: "failed",
  cancelled: "ended",
};

/**
 * The one line that answers the Creator's first question: is it waiting on the AI, or on me? Its
 * first words ("Waiting on you") are set large, the rest small below; the mark between them is still
 * read out, but not drawn.
 */
function WhereItIs({ generation }: { generation: Generation }) {
  const [, head, mark, rest] = /^([^:.]+)([:.])\s*([\s\S]*)$/.exec(whereItIs(generation)) ?? [];
  return (
    <div className="site-status">
      <i className="site-pip" data-kind={PIPS[generation.state]} aria-hidden="true" />
      <p className="generation-where" role="status" data-state={generation.state}>
        {head === undefined ? (
          whereItIs(generation)
        ) : (
          <>
            <b>{head}</b>
            <span className="site-unseen">{mark} </span>
            <span>{rest}</span>
          </>
        )}
      </p>
    </div>
  );
}

/**
 * Cancelling, in two steps like the Screen's "Remove a Player…": the first click asks, saying it still
 * counts toward the day (a Generation toward today's Generations, a Revision toward today's changes).
 */
function CancelAsksFirst({ kind, busy, onCancel }: { kind: Generation["kind"]; busy: boolean; onCancel: () => void }) {
  const [asking, setAsking] = useState(false);
  const what = kind === "revision" ? "Cancel this change" : "Cancel this Generation";
  if (!asking) {
    return (
      <p className="page-actions">
        <button type="button" className="page-button page-button-small page-button-quiet" disabled={busy} onClick={() => setAsking(true)}>
          {what}…
        </button>
      </p>
    );
  }
  return (
    <div className="generation-cancel" role="dialog" aria-label={what}>
      <span>Cancel? It still counts toward today's {kind === "revision" ? "changes" : "Generations"}.</span>
      <button type="button" className="page-button page-button-small" disabled={busy} onClick={onCancel}>
        Yes, cancel it
      </button>
      {/* The safe answer has the focus. */}
      <button type="button" className="page-button page-button-small page-button-quiet" autoFocus onClick={() => setAsking(false)}>
        Keep going
      </button>
    </div>
  );
}

/**
 * Every step, in order, with what it found: the problems are what the site told the AI. A problem that
 * repeats the step before it is shown once, with the number of tries it came up in (maker/track.ts).
 */
function Track({ steps }: { steps: readonly Step[] }) {
  if (steps.length === 0) return null;
  return (
    <section>
      <h2>Each step so far</h2>
      <ol className="generation-steps">
        {stepLines(steps).map(({ step, problems, repeated }) => (
          <li key={step.number}>
            <span>
              <b>{KINDS[step.kind]}</b>: {step.outcome === null ? "under way" : (OUTCOMES[step.outcome] ?? step.outcome)}
            </span>
            {problems.length === 0 ? null : (
              <>
                <p className="site-label" id={`told-${step.number}`}>
                  What the site told the AI
                </p>
                <ul className="my-problems" aria-labelledby={`told-${step.number}`}>
                  {problems.map((problem, n) => (
                    <li key={n}>
                      {problem.text}
                      {problem.tries === 1 ? "" : ` (in ${problem.tries} tries)`}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {repeated === 0 ? null : (
              <p className="page-quiet">{problems.length === 0 ? "The same as the last try, shown above." : `And ${repeated === 1 ? "one problem" : `${repeated} problems`} the same as the last try, shown above.`}</p>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** The Concept in review, as a form: every field the Creator may change, then approve or send back. */
function ConceptReview(props: {
  concept: Concept;
  asksLeft: number;
  canRedraft: boolean;
  busy: boolean;
  onSave: (concept: Concept) => void;
  onApprove: (concept: Concept) => void;
  onRedraft: (note: string, concept: Concept) => void;
}) {
  const [concept, setConcept] = useState<Concept>(props.concept);
  const [note, setNote] = useState("");
  const noteMax = useSiteConfig()?.lengths.noteMax;
  const set = (change: Partial<Concept>) => setConcept({ ...concept, ...change });
  const setPhase = (at: number, change: Partial<Concept["phases"][number]>) => set({ phases: concept.phases.map((phase, n) => (n === at ? { ...phase, ...change } : phase)) });
  const number = (text: string) => (text.trim() === "" ? Number.NaN : Number(text));

  function sendBack(event: FormEvent): void {
    event.preventDefault();
    props.onRedraft(note, concept);
  }

  return (
    <section className="generation-concept page-split">
      <form className="page-form" onSubmit={(event) => (event.preventDefault(), props.onApprove(concept))}>
        <h2>The Concept</h2>
        <label>
          Title
          <input value={concept.title} onChange={(event) => set({ title: event.target.value })} />
        </label>
        <label>
          What it is
          <textarea rows={3} value={concept.pitch} onChange={(event) => set({ pitch: event.target.value })} />
        </label>
        <div className="generation-players">
          <label>
            Fewest Players
            <input type="number" min={1} max={MAX_SEATS} value={Number.isNaN(concept.players.min) ? "" : concept.players.min} onChange={(event) => set({ players: { ...concept.players, min: number(event.target.value) } })} />
          </label>
          <label>
            Most Players
            <input type="number" min={1} max={MAX_SEATS} value={Number.isNaN(concept.players.max) ? "" : concept.players.max} onChange={(event) => set({ players: { ...concept.players, max: number(event.target.value) } })} />
          </label>
        </div>
        {concept.phases.map((phase, at) => (
          <fieldset key={phase.id} className="generation-phase">
            <legend>
              Phase {at + 1} ({phase.id})
            </legend>
            <label>
              Name
              <input value={phase.name} onChange={(event) => setPhase(at, { name: event.target.value })} />
            </label>
            <label>
              On the Screen
              <textarea rows={2} value={phase.screen} onChange={(event) => setPhase(at, { screen: event.target.value })} />
            </label>
            <label>
              On each phone
              <textarea rows={2} value={phase.phone} onChange={(event) => setPhase(at, { phone: event.target.value })} />
            </label>
            <label>
              What ends it
              <textarea rows={2} value={phase.ends} onChange={(event) => setPhase(at, { ends: event.target.value })} />
            </label>
          </fieldset>
        ))}
        <label>
          Scoring
          <select value={concept.scoring.kind} onChange={(event) => set({ scoring: { ...concept.scoring, kind: event.target.value as Concept["scoring"]["kind"] } })}>
            <option value="none">None</option>
            <option value="points">Points</option>
            <option value="winner">A winner</option>
          </select>
        </label>
        <label>
          How scoring works
          <textarea rows={2} value={concept.scoring.how} onChange={(event) => set({ scoring: { ...concept.scoring, how: event.target.value } })} />
        </label>
        <label>
          How long a Match takes
          <input value={concept.length} onChange={(event) => set({ length: event.target.value })} />
        </label>
        <p className="page-quiet">Its Look (colours, font and corners) stays as the AI chose it.</p>
        <div className="page-actions">
          <button type="submit" className="page-button" disabled={props.busy}>
            Approve and make the Game
          </button>
          <button type="button" className="page-button page-button-quiet" disabled={props.busy} onClick={() => props.onSave(concept)}>
            Save my changes
          </button>
        </div>
      </form>
      {props.canRedraft ? (
        <form className="page-form site-board" onSubmit={sendBack}>
          <label>
            Or ask the AI for a new draft (with your changes so far): what should change?
            <textarea rows={3} maxLength={noteMax} value={note} onChange={(event) => setNote(event.target.value)} />
          </label>
          <p className="page-quiet">
            The AI may be asked {props.asksLeft} more times for this Game. A new draft uses some of them, and writing the Game needs the rest.
          </p>
          <button type="submit" className="page-button page-button-quiet" disabled={props.busy || note.trim() === ""}>
            Ask for a new draft
          </button>
        </form>
      ) : (
        <p className="page-quiet">
          The AI may be asked only {props.asksLeft} more times for this Game: too few for a new draft and then writing the Game. Approve this Concept, or cancel it.
        </p>
      )}
    </section>
  );
}
