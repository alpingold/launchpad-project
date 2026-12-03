// /make/ai: describe an idea, and the site's AI makes a Game of it. The AI first drafts a
// Concept for the Creator to read and approve; the Generation's own page (/my/generations/<id>)
// follows it from there. With the AI maker off, or no key saved, the page says so. From a failed
// or cancelled Generation (/make/ai?from=<id>), the idea box starts with that Generation's idea, read
// from the site: only the id is in the address. Nothing starts until the Creator presses the button.
import { useEffect, useState, type FormEvent } from "react";
import { needsACreator } from "../creator/needs-a-creator.js";
import { generation, keyStatus, startGeneration } from "../maker/maker-api.js";
import { useAiMaker, useSiteConfig } from "../site-config.js";
import { Notice } from "./Notice.js";
import { PageShell } from "./PageShell.js";

export function AiMakePage() {
  const aiMaker = useAiMaker();
  const ideaMax = useSiteConfig()?.lengths.ideaMax;
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const [idea, setIdea] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void keyStatus().then((reply) => {
      if (needsACreator(reply.status)) return;
      setHasKey(reply.ok && reply.value.saved && reply.value.usable !== false);
    });
    // Trying a Generation's idea again. Another member's Generation, or one that can't be read, leaves the box as it was.
    const from = new URLSearchParams(location.search).get("from");
    if (from === null || from === "") return;
    void generation(from).then((reply) => {
      if (!reply.ok || reply.value.kind !== "generation") return;
      const before = reply.value.idea;
      // Whatever the Creator has typed meanwhile is kept.
      setIdea((typed) => (typed === "" ? before : typed));
    });
  }, []);

  async function start(event: FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    const reply = await startGeneration(idea);
    setBusy(false);
    if (!reply.ok) return setError(reply.error);
    location.assign(`/my/generations/${encodeURIComponent(reply.value.id)}`);
  }

  return (
    <PageShell nav width="narrow" back={{ to: "/my/games", label: "My Games" }} title="Describe your Game">
      <p className="page-lead">
        Say what happens and what makes it fun, in a few sentences. The site's AI drafts its design first (a Concept) for you to read, change and approve; then it writes the Game,
        and the site plays it through to check it works. It takes a few minutes, and uses your GenAI Studio key.
      </p>
      {aiMaker === false ? (
        <Notice role="status">
          The site's AI maker isn't available yet.
        </Notice>
      ) : null}
      {aiMaker === true && hasKey === false ? (
        <Notice role="status">
          The AI uses your own GenAI Studio key: <a href="/my/genai-key">save your key</a> first.
        </Notice>
      ) : null}
      <Notice role="alert">{error}</Notice>
      {aiMaker === true && hasKey === true ? (
        <form className="page-form" onSubmit={(event) => void start(event)}>
          <label>
            Your idea
            <textarea rows={6} maxLength={ideaMax} value={idea} onChange={(event) => setIdea(event.target.value)} />
          </label>
          <div className="page-bar">
            <p className="page-quiet">
              {idea.length} of {ideaMax} characters. <a href="/my/genai-key">Change your key</a>
            </p>
            <button className="page-button" type="submit" disabled={busy || idea.trim() === ""}>
              {busy ? "Starting…" : "Draft a Concept"}
            </button>
          </div>
        </form>
      ) : null}
    </PageShell>
  );
}
