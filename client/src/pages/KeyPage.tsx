// /my/genai-key: the Creator's own Purdue GenAI Studio key, which the site's AI maker uses to make
// Games for them. Save it, see whether one is saved (its last 4 characters only), delete it.
import { useEffect, useState, type FormEvent } from "react";
import { needsACreator } from "../creator/needs-a-creator.js";
import { deleteKey, keyStatus, saveKey, type KeyStatus } from "../maker/maker-api.js";
import { useAiMaker } from "../site-config.js";
import { Notice } from "./Notice.js";
import { PageShell } from "./PageShell.js";
import { StateLabel } from "./site-parts.js";

export function KeyPage() {
  const [status, setStatus] = useState<KeyStatus | null>(null);
  const aiMaker = useAiMaker();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    void keyStatus().then((reply) => {
      if (needsACreator(reply.status)) return;
      if (reply.ok) setStatus(reply.value);
      else setError(reply.error);
    });
  }, []);

  async function save(event: FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setSaid(null);
    const reply = await saveKey(key);
    setBusy(false);
    if (!reply.ok) return setError(reply.error);
    setStatus(reply.value);
    setKey("");
    setError(null);
    setSaid("Saved. GenAI Studio accepted the key.");
  }

  async function remove(): Promise<void> {
    setBusy(true);
    const reply = await deleteKey();
    setBusy(false);
    if (!reply.ok) return setError(reply.error);
    setStatus(reply.value);
    setError(null);
    setSaid("Deleted. The site no longer has your key.");
  }

  return (
    <PageShell nav width="narrow" back={{ to: "/my/games", label: "My Games" }} title="Your GenAI Studio key">
      <p className="page-lead">
        The site's AI maker makes Games with Purdue's GenAI Studio, using your own key, so each Game it makes for you is asked for with your key and counts as your use of
        GenAI Studio. You get a key from GenAI Studio's own settings.
      </p>
      <p className="page-lead">The site keeps your key encrypted, and never shows it again once saved: only its last 4 characters. You can delete it here at any time.</p>
      {aiMaker === false ? (
        <Notice role="status">
          The site's AI maker isn't available yet, so a key can't be saved for now.
        </Notice>
      ) : null}
      <Notice role="alert">{error}</Notice>
      {said === null ? null : <p role="status">{said}</p>}
      {status === null ? null : status.saved ? (
        <section className="site-board key-saved">
          <div>
            <h2 className="site-label">Saved key</h2>
            {/* The dots stand for the characters the site never shows again. */}
            <p className="key-shown" aria-hidden="true">
              •••• •••• {status.last4}
            </p>
            <p className="page-quiet">Your key ending in {status.last4} is saved.</p>
          </div>
          <StateLabel kind="filled">Saved</StateLabel>
          {status.usable === false ? (
            <Notice role="status">
              The site can't use it any more (its server was rebuilt since). Save your key again.
            </Notice>
          ) : null}
          <button type="button" className="page-button page-button-small page-button-quiet" disabled={busy} onClick={() => void remove()}>
            Delete my key
          </button>
        </section>
      ) : (
        <p>No key is saved.</p>
      )}
      {aiMaker === true ? (
        <form className="page-form" onSubmit={(event) => void save(event)}>
          <label>
            {status?.saved === true ? "Replace it with a new key" : "GenAI Studio key"}
            {/* Not a password field: browsers offer to save those in their password manager, and
                ignore "off". The site has no passwords, and the key must not be copied there. */}
            <input className="key-input" type="text" autoComplete="off" autoCapitalize="off" spellCheck={false} data-1p-ignore data-lpignore="true" value={key} onChange={(event) => setKey(event.target.value)} />
          </label>
          <p className="page-quiet">Your key is used only for the Games you ask the site's AI to make or change.</p>
          <button className="page-button" type="submit" disabled={busy || key.trim() === ""}>
            {busy ? "Checking it with GenAI Studio…" : "Save the key"}
          </button>
        </form>
      ) : null}
    </PageShell>
  );
}
