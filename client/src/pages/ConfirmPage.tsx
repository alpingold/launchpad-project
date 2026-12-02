// /sign-in/confirm#<token>: the page the emailed link opens. Opening it does nothing: Purdue's mail
// is scanned by a service that opens every link, and that must not sign anyone in or use the link
// up. Only pressing the button sends the token. The token is after the #, so the browser never
// sends it to the server in the address, and it never reaches a log or a Referer header.
import { useState } from "react";
import { post, type Me } from "../account/account-api.js";
import { takeWhereTo } from "../account/after-sign-in.js";
import { Notice } from "./Notice.js";
import { PageShell } from "./PageShell.js";

export function ConfirmPage({ hash = typeof location === "undefined" ? "" : location.hash }: { hash?: string }) {
  const token = hash.replace(/^#/, "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function confirm(): Promise<void> {
    setBusy(true);
    const reply = await post<{ account: Me }>("/api/sign-in/confirm", { token });
    if (!reply.ok) {
      setBusy(false);
      return setError(reply.error);
    }
    // The token is used up; take it out of the address and the history all the same.
    history.replaceState(null, "", "/sign-in/confirm");
    // A new account picks its name first; then, as now, where the visitor was going.
    location.assign(reply.value.account.displayName === null ? "/sign-in/name" : takeWhereTo());
  }

  if (token === "") {
    return (
      <PageShell title="Sign in">
        <p>This page needs the link from your sign-in email. Open the link from the email itself.</p>
        <p>
          <a href="/sign-in">Ask for a sign-in link</a>
        </p>
      </PageShell>
    );
  }
  return (
    <PageShell title="Sign in to BoilerGames">
      <p>Press the button to finish signing in on this device.</p>
      {error === null ? (
        <button type="button" className="page-button" disabled={busy} onClick={() => void confirm()}>
          Sign in
        </button>
      ) : (
        <>
          <Notice role="alert">
            {error}
          </Notice>
          <p>
            <a href="/sign-in">Ask for a new sign-in link</a>
          </p>
        </>
      )}
    </PageShell>
  );
}
