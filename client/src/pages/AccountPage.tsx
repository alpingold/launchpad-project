// /account: the signed-in account's own page. Who is signed in; the display name and the Profile's
// description, each with its own Save, the Avatar and the way to change it, and the way to the
// Profile; signing out; and "Delete my account", which is confirmed on a second step: it lists what
// goes, says what the backups keep, and only deletes once the account's own email address has been
// typed.
import { useEffect, useState, type FormEvent } from "react";
import { deleteAccount, post, signOut, whoIsSignedIn, type Me } from "../account/account-api.js";
import { AvatarDrawn } from "../avatar/Avatar.js";
import { myGames } from "../creator/creator-api.js";
import { profileAddress } from "../library/library-api.js";
import { useSiteConfig, type SiteConfig } from "../site-config.js";
import { Notice } from "./Notice.js";
import { PageShell } from "./PageShell.js";

/** Which of the two was just saved, so the page can say so. */
type Saved = "name" | "description";

/**
 * The public part of the account, edited: the display name and the Profile's description, together,
 * then the "Your Profile" card. Each of the two has its own Save; the server checks both again
 * (their lengths, the blocked words, and that a name isn't taken) and its refusal is shown as it
 * says it. `lengths` are the site's own numbers. The Avatar is shown in the "Your Profile" board,
 * and changed on its own page (/account/avatar).
 */
export function ProfileEditor({
  me,
  lengths,
  saved = null,
  onSaved,
}: {
  me: Me;
  lengths: Pick<SiteConfig["lengths"], "displayNameMin" | "displayNameMax" | "profileDescriptionMax"> | undefined;
  saved?: Saved | null;
  onSaved: (me: Me, what: Saved) => void;
}) {
  const [name, setName] = useState(me.displayName ?? "");
  const [description, setDescription] = useState(me.description);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ readonly at: Saved; readonly text: string } | null>(null);

  async function save(event: FormEvent, what: Saved): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const reply = what === "name" ? await post<{ account: Me }>("/api/me/display-name", { displayName: name }) : await post<{ account: Me }>("/api/me/description", { description });
    setBusy(false);
    if (reply.ok) return onSaved(reply.value.account, what);
    setError({ at: what, text: reply.error });
  }

  return (
    <>
      <form className="page-form" onSubmit={(event) => void save(event, "name")}>
        <label>
          Display name
          <input autoComplete="nickname" required minLength={lengths?.displayNameMin} maxLength={lengths?.displayNameMax} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <Notice role="alert">{error?.at === "name" ? error.text : null}</Notice>
        <div className="page-bar">
          <p className="page-quiet">Shown on your Profile and on every Game you publish.</p>
          <button className="page-button" type="submit" disabled={busy || name.trim() === "" || name === me.displayName}>
            Save name
          </button>
        </div>
        <Notice role="status">{saved === "name" ? "Your name is saved." : null}</Notice>
      </form>

      <form className="page-form" onSubmit={(event) => void save(event, "description")}>
        <label>
          Profile description
          <textarea rows={4} maxLength={lengths?.profileDescriptionMax} value={description} onChange={(event) => setDescription(event.target.value)} />
        </label>
        <Notice role="alert">{error?.at === "description" ? error.text : null}</Notice>
        <div className="page-bar">
          <p className="page-quiet">Plain text. No links, no pictures.</p>
          <button className="page-button" type="submit" disabled={busy || description === me.description}>
            Save description
          </button>
        </div>
        <Notice role="status">{saved === "description" ? "Your description is saved." : null}</Notice>
      </form>

      <section className="site-board account-profile">
        <div className="account-avatar">
          <AvatarDrawn avatar={me.avatar} label="Your Avatar" />
        </div>
        <div className="account-profile-words">
          <h2>Your Profile</h2>
          <p className="page-quiet">Your name, your Avatar, a description and your published Games, on a public page.</p>
          <p className="page-actions">
            <a className="page-button page-button-small" href="/account/avatar">
              Change your Avatar
            </a>
            {me.displayName === null ? null : (
              <a className="page-button page-button-small page-button-quiet" href={profileAddress(me.displayName)}>
                See your Profile
              </a>
            )}
          </p>
        </div>
      </section>
    </>
  );
}

/** "your 3 Games", "your 1 Game"; "your Games" while the count isn't known; "any Games you make" for none. */
function theirGames(count: number | undefined): string {
  if (count === undefined) return "your Games";
  if (count === 0) return "any Games you make";
  return count === 1 ? "your 1 Game" : `your ${count} Games`;
}

/**
 * The confirm step. Keeping the account is the yellow button; the other stays dashed until the
 * address typed is the account's own, which the server checks again (sign-in.ts, DELETE /api/me).
 */
export function DeleteAccountStep({ me, games, onKeep, onDeleted }: { me: Me; games: number | undefined; onKeep: () => void; onDeleted: () => void }) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const matches = typed.trim().toLowerCase() === me.email;

  async function remove(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!matches) return;
    setBusy(true);
    const reply = await deleteAccount(typed);
    setBusy(false);
    if (reply.ok) return onDeleted();
    setError(reply.error);
  }

  return (
    <form className="page-form page-notice account-delete" onSubmit={(event) => void remove(event)}>
      <h1>Delete your account?</h1>
      <p>This removes everything the site holds about you, at once, and it can't be undone:</p>
      <ul className="my-problems">
        <li>your account, your display name and your Profile</li>
        <li>{theirGames(games)}, every Version of them and their code. They leave the Library straight away</li>
        <li>the Votes you gave, and the Votes your Games were given</li>
        <li>your Generations, with their ideas and Concepts, and your saved GenAI Studio key</li>
      </ul>
      <p className="page-quiet">The nightly backups still hold a copy for up to 60 days, then it is gone from those too.</p>
      <label>
        Type your email address to confirm
        <input type="email" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder={me.email} value={typed} onChange={(event) => setTyped(event.target.value)} />
      </label>
      <Notice role="alert">{error}</Notice>
      <div className="page-actions">
        <button className="page-button" type="button" onClick={onKeep}>
          Keep my account
        </button>
        <button className="page-button page-button-quiet" type="submit" disabled={!matches || busy}>
          Delete my account and everything in it
        </button>
      </div>
    </form>
  );
}

export function AccountPage() {
  // undefined: not known yet.
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [games, setGames] = useState<number | undefined>(undefined);
  const [step, setStep] = useState<"account" | "confirm" | "deleted">("account");
  const [saved, setSaved] = useState<Saved | null>(null);
  const lengths = useSiteConfig()?.lengths;
  useEffect(() => {
    void whoIsSignedIn().then(setMe);
    void myGames().then((reply) => {
      if (reply.ok) setGames(reply.value.games.length);
    });
  }, []);

  // Its own key: the top bar is drawn afresh, and finds nobody signed in.
  if (step === "deleted") {
    return (
      <PageShell key="deleted" nav width="narrow" name="account" title="Your account is deleted">
        <p className="page-lead">Everything the site held about you is gone, and this browser is signed out. The nightly backups still hold a copy for up to 60 days.</p>
        <p>
          <a href="/">Go to the home page</a>
        </p>
      </PageShell>
    );
  }
  if (me === undefined) return <PageShell nav width="narrow" name="account" />;
  if (me === null) {
    return (
      <PageShell nav width="narrow" name="account" title="Your account">
        <p>
          You're not signed in. <a href="/sign-in">Sign in</a> first.
        </p>
      </PageShell>
    );
  }
  if (step === "confirm") {
    return (
      <PageShell nav width="narrow" name="account">
        <DeleteAccountStep me={me} games={games} onKeep={() => setStep("account")} onDeleted={() => setStep("deleted")} />
      </PageShell>
    );
  }
  // Keyed by the name: once a new one is saved, the top bar is drawn afresh and shows it.
  return (
    <PageShell key={me.displayName} nav width="narrow" name="account" title="Your account">
      <p className="page-lead">Signed in as {me.email}. Your email is never shown to anyone.</p>
      <ProfileEditor
        me={me}
        lengths={lengths}
        saved={saved}
        onSaved={(now, what) => {
          setMe(now);
          setSaved(what);
        }}
      />
      <div className="page-actions account-end">
        <button
          className="page-button page-button-quiet"
          type="button"
          onClick={() => {
            void signOut().then((done) => {
              if (done.ok) location.assign("/");
            });
          }}
        >
          Sign out
        </button>
        <button className="page-link page-quiet" type="button" onClick={() => setStep("confirm")}>
          Delete my account
        </button>
      </div>
    </PageShell>
  );
}
