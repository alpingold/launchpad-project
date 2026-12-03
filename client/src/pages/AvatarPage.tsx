// /account/avatar: where a member puts their Avatar together. A preview that stays in sight, then
// a row for each part: head, eyes, mouth, brows, nose, face colour, background colour.
//
// Each shape's choice is drawn on the Avatar as it is now, so a choice shows its result before it
// is pressed. Nothing is saved until "Save Avatar": the server then checks the seven choices again
// (server/src/avatars.ts). "Random" rolls all seven. Nothing is uploaded: there is no file to choose.
//
// On a phone it is one column for one thumb: the preview stays at the top of the window and Save
// at its bottom while the rows scroll between them, every choice is a button large enough to
// press, and Save is the width of the page.
import { useEffect, useState } from "react";
import { saveAvatar, whoIsSignedIn, type Me } from "../account/account-api.js";
import { AVATAR_PARTS, AvatarDrawn, randomAvatar, sameAvatar, type Avatar } from "../avatar/Avatar.js";
import { profileAddress } from "../library/library-api.js";
import { Notice } from "./Notice.js";
import { PageShell } from "./PageShell.js";

/** The sizes an Avatar is shown at around the site, in pixels: a Profile on a phone, a Game's page, a "made by" line. */
const AROUND_THE_SITE = [96, 40, 24];

/**
 * The editor. `me.avatar` is what is saved; `start` is what the editor opens showing, when that is
 * something else (a test's).
 */
export function AvatarEditor({ me, start, onSaved }: { me: Me; start?: Avatar; onSaved: (me: Me) => void }) {
  const [avatar, setAvatar] = useState<Avatar>(start ?? me.avatar);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const changed = !sameAvatar(avatar, me.avatar);

  function choose(next: Avatar): void {
    setAvatar(next);
    setSaved(false);
    setError(null);
  }

  async function save(): Promise<void> {
    setBusy(true);
    setError(null);
    const reply = await saveAvatar(avatar);
    setBusy(false);
    if (!reply.ok) return setError(reply.error);
    setSaved(true);
    onSaved(reply.value.account);
  }

  return (
    <div className="avatar-editor">
      <div className="avatar-side">
        <div className="avatar-preview">
          <div className="avatar-preview-big">
            <AvatarDrawn avatar={avatar} label="Your Avatar as it is now" />
          </div>
          <div className="avatar-preview-more">
            <p className="avatar-sizes">
              {AROUND_THE_SITE.map((size) => (
                <AvatarDrawn key={size} avatar={avatar} size={size} />
              ))}
              <span className="page-quiet">as it appears around the site</span>
            </p>
            <button className="page-button page-button-quiet" type="button" onClick={() => choose(randomAvatar())}>
              Random
            </button>
          </div>
        </div>
        <div className="avatar-save">
          <button className="page-button page-button-big" type="button" disabled={busy || !changed} onClick={() => void save()}>
            Save Avatar
          </button>
          <Notice role="alert">{error}</Notice>
          <Notice role="status">
            {saved && !changed ? (
              <>
                Your Avatar is saved. {me.displayName === null ? null : <a href={profileAddress(me.displayName)}>See your Profile</a>}
              </>
            ) : null}
          </Notice>
        </div>
      </div>
      <div className="avatar-parts">
        {AVATAR_PARTS.map(({ part, label, choices, colours }) => (
          <div key={part} className="avatar-part" role="group" aria-label={label}>
            <p className="site-label">{label}</p>
            <div className="avatar-choices">
              {choices.map((name, index) => (
                <button
                  key={name}
                  type="button"
                  className={colours === undefined ? "avatar-choice" : "avatar-choice avatar-colour"}
                  aria-label={name}
                  title={name}
                  aria-pressed={avatar[part] === index}
                  // A colour is shown as itself. The colour is one of the site's own (Avatar.tsx), never a visitor's.
                  style={colours === undefined ? undefined : { background: colours[index] }}
                  onClick={() => choose({ ...avatar, [part]: index })}
                >
                  {colours === undefined ? <AvatarDrawn avatar={{ ...avatar, [part]: index }} /> : null}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AvatarPage() {
  // undefined: not known yet.
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  useEffect(() => {
    void whoIsSignedIn().then(setMe);
  }, []);
  const back = { to: "/account", label: "Your account" };

  if (me === undefined) return <PageShell nav name="avatar" />;
  if (me === null) {
    return (
      <PageShell nav width="narrow" name="avatar" title="Your Avatar">
        <p>
          You're not signed in. <a href="/sign-in">Sign in</a> first.
        </p>
      </PageShell>
    );
  }
  return (
    <PageShell nav name="avatar" back={back} title="Your Avatar">
      <AvatarEditor me={me} onSaved={setMe} />
    </PageShell>
  );
}
