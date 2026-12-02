// /sign-in: a Purdue email address in, a link out by email. No password, ever. Once the link is
// sent, the page says where it went, and offers to send it again or to use another address.
import { useEffect, useState, type FormEvent } from "react";
import { post } from "../account/account-api.js";
import { rememberWhereTo } from "../account/after-sign-in.js";
import { Notice } from "./Notice.js";
import { PageShell } from "./PageShell.js";

export function SignInPage() {
  const [email, setEmail] = useState("");
  /** Where the link went, and whether it has been sent there more than once. */
  const [sent, setSent] = useState<{ readonly to: string; readonly again: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Sent here from a page that needs an account (/sign-in?next=/my/games): go back there after.
  useEffect(() => rememberWhereTo(new URLSearchParams(location.search).get("next")), []);

  /** Asks for a link to `address`. Too many asked for, or an address that isn't Purdue's: the site says why. */
  async function send(address: string, again: boolean): Promise<void> {
    setBusy(true);
    const reply = await post("/api/sign-in", { email: address });
    setBusy(false);
    if (reply.ok) {
      setSent({ to: address.trim().toLowerCase(), again });
      setError(null);
    } else {
      setError(reply.error);
    }
  }

  function ask(event: FormEvent): void {
    event.preventDefault();
    void send(email, false);
  }

  function useAnother(): void {
    setSent(null);
    setEmail("");
    setError(null);
  }

  return (
    <PageShell nav width="narrow" name="page-sign-in" title={sent === null ? "Sign in" : "Check your email"}>
      {sent === null ? (
        <form className="page-form" onSubmit={ask}>
          <p className="page-lead">
            Enter your Purdue email address. We'll email you a link that signs you in: there is no password. You only need this to make Games and to Vote: playing needs no account.
          </p>
          <label>
            Purdue email
            <input type="email" autoComplete="email" inputMode="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <Notice role="alert">{error}</Notice>
          <button className="page-button page-button-big" type="submit" disabled={busy}>
            Email me a link
          </button>
        </form>
      ) : (
        <>
          <p role="status">
            We sent {sent.again ? "another" : "a"} sign-in link to <strong>{sent.to}</strong>. Open it on this device and press the button there. The link works for 15 minutes.
          </p>
          <p className="page-lead">Nothing after a minute? Look in your junk folder first.</p>
          <Notice role="alert">{error}</Notice>
          <p className="page-actions">
            <button type="button" className="page-button page-button-quiet" disabled={busy} onClick={() => void send(sent.to, true)}>
              Send it again
            </button>
            <button type="button" className="page-link" onClick={useAnother}>
              Use another address
            </button>
          </p>
        </>
      )}
      <p className="page-quiet">
        What the site keeps about an account, and how to have one removed: <a href="/privacy">the privacy page</a>.
      </p>
    </PageShell>
  );
}
