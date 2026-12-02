// /sign-in/name: a new account picks its display name, the name other people will see. Its email
// address is never shown to anyone else.
import { useEffect, useState, type FormEvent } from "react";
import { post, whoIsSignedIn, type Me } from "../account/account-api.js";
import { takeWhereTo } from "../account/after-sign-in.js";
import { useSiteConfig } from "../site-config.js";
import { Notice } from "./Notice.js";
import { PageShell } from "./PageShell.js";

export function NamePage() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // How long a display name may be: the site's own numbers, which it checks again when the name is saved.
  const lengths = useSiteConfig()?.lengths;
  useEffect(() => {
    void whoIsSignedIn().then((found) => {
      setMe(found);
      if (found?.displayName != null) setName(found.displayName);
    });
  }, []);

  async function save(event: FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    const reply = await post("/api/me/display-name", { displayName: name });
    setBusy(false);
    if (reply.ok) return location.assign(takeWhereTo());
    setError(reply.error);
  }

  if (me === undefined) return <PageShell nav width="narrow" />;
  if (me === null) {
    return (
      <PageShell nav width="narrow" title="Pick a display name">
        <p>
          You're not signed in. <a href="/sign-in">Sign in</a> first.
        </p>
      </PageShell>
    );
  }
  return (
    <PageShell nav width="narrow" title="Pick a display name">
      <form className="page-form" onSubmit={(event) => void save(event)}>
        <p className="page-lead">This is the name other people see on the Games you make. Your email address is never shown to anyone.</p>
        <label>
          Display name
          <input autoComplete="nickname" required minLength={lengths?.displayNameMin} maxLength={lengths?.displayNameMax} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <Notice role="alert">{error}</Notice>
        <button className="page-button page-button-big" type="submit" disabled={busy}>
          Save
        </button>
      </form>
    </PageShell>
  );
}
