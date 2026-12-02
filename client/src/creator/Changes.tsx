// See what changed: one Version of a Creator's Game compared with the one before it, on the Game's
// own page (/my/games/<id>). The comparing itself is compare.ts; this draws it.
import { useEffect, useState } from "react";
import { Notice } from "../pages/Notice.js";
import { compareVersions, type ComparedLine, type Comparison } from "./compare.js";
import { sourcePath, versionSource, type Version } from "./creator-api.js";

const SIGNS = { added: "+", removed: "−", same: " " } as const;
const WORDS = { added: "Added", removed: "Removed", same: "" } as const;

/**
 * What changed from one Version to the next, line by line, worked out here in the browser. Each
 * added or removed line is marked three ways: a sign, a word and a colour.
 */
export function Changes({ gameId, older, newer }: { gameId: string; older: Version; newer: Version }) {
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    Promise.all([versionSource(gameId, older.id), versionSource(gameId, newer.id)])
      .then(([before, after]) => compareVersions(before, after))
      .then(
        (result) => current && setComparison(result),
        (failed: unknown) => current && setError((failed as Error).message),
      );
    return () => {
      current = false;
    };
  }, [gameId, older.id, newer.id]);

  const label = `What changed from Version ${older.number} to Version ${newer.number}`;
  return (
    <section className="my-changes" aria-label={label}>
      <Notice role="alert">{error}</Notice>
      {comparison === null && error === null ? <p>Comparing…</p> : null}
      {comparison?.kind === "tooLong" ? (
        <p>
          Comparing these two Versions took too long. Download both and compare them yourself:{" "}
          <a href={sourcePath(gameId, older.id)} download={`version-${older.number}.ts`}>
            Version {older.number}
          </a>{" "}
          and{" "}
          <a href={sourcePath(gameId, newer.id)} download={`version-${newer.number}.ts`}>
            Version {newer.number}
          </a>
          .
        </p>
      ) : null}
      {comparison?.kind === "compared" ? (
        <>
          <p>
            {comparison.added === 0 && comparison.removed === 0
              ? `No lines changed from Version ${older.number}.`
              : `From Version ${older.number}: ${comparison.added} ${comparison.added === 1 ? "line" : "lines"} added, ${comparison.removed} removed.`}
          </p>
          {comparison.added === 0 && comparison.removed === 0 ? null : (
            <div className="my-diff">
              {comparison.lines.map((line, at) => (
                <DiffLine key={at} line={line} />
              ))}
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}

function DiffLine({ line }: { line: ComparedLine }) {
  if (line.kind === "unchanged") {
    return <div className="my-diff-line" data-kind="unchanged">{`… ${line.count} unchanged ${line.count === 1 ? "line" : "lines"}`}</div>;
  }
  const number = line.kind === "removed" ? line.oldNumber : line.newNumber;
  return (
    <div className="my-diff-line" data-kind={line.kind}>
      <span className="my-diff-sign" aria-hidden="true">
        {SIGNS[line.kind]}
      </span>
      <span className="my-diff-word">{WORDS[line.kind]}</span>
      <span className="my-diff-number">{number}</span>
      <code>{line.text}</code>
    </div>
  );
}
