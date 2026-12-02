// /profile/<display name>: a Creator's public page. Their Avatar, their name, the description they wrote and
// their published Games, each in the Library's row. Nothing private is here: the server's answer
// holds none (server/src/profiles.ts). No links and no pictures: the description is written as
// text, and an address in it stays text.
//
// A Creator looking at their own Profile also gets the buttons that lead to where the Avatar is
// changed (/account/avatar) and where the name and description are edited (/account).
import { useEffect, useState } from "react";
import { whoIsSignedIn } from "../account/account-api.js";
import { AvatarDrawn } from "../avatar/Avatar.js";
import { profile as fetchProfile, type Profile } from "../library/library-api.js";
import { LibraryRow } from "./LibraryPage.js";
import { Notice } from "./Notice.js";
import { PageShell } from "./PageShell.js";

export function ProfilePage({ name }: { name: string }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The signed-in account's display name, if anyone is signed in: a display name is one Creator's alone.
  const [myName, setMyName] = useState<string | null>(null);
  useEffect(() => {
    void fetchProfile(name).then((reply) => {
      if (reply.ok) setProfile(reply.value);
      else setError(reply.status === 404 ? "There's no such Profile. The Creator may have changed their name or deleted their account." : reply.error);
    });
    void whoIsSignedIn().then((me) => setMyName(me?.displayName ?? null));
  }, [name]);

  return (
    <PageShell nav name="profile">
      <Notice role="alert">{error}</Notice>
      {profile === null ? null : <ProfileShown profile={profile} own={myName === profile.name} />}
    </PageShell>
  );
}

/** What the page shows of a Profile once it has loaded. `own`: the Creator themself is looking. */
export function ProfileShown({ profile, own }: { profile: Profile; own: boolean }) {
  return (
    <>
      <div className="profile-head">
        {/* The Avatar, drawn at the size pages.css gives its place. */}
        <div className="profile-avatar">
          <AvatarDrawn avatar={profile.avatar} label={`${profile.name}'s Avatar`} />
        </div>
        <div className="profile-words">
          <p className="site-label">{own ? "Creator, and this is you" : "Creator"}</p>
          <h1>{profile.name}</h1>
          {/* A stranger's text: React writes it as text, never as markup. */}
          {profile.description === "" ? null : <p className="profile-description">{profile.description}</p>}
          {own ? (
            <p className="page-actions profile-own">
              <a className="page-button page-button-small" href="/account/avatar">
                Change your Avatar
              </a>
              <a className="page-button page-button-small page-button-quiet" href="/account">
                Edit name and description
              </a>
            </p>
          ) : null}
        </div>
      </div>
      <h2>Published Games</h2>
      {profile.games.length === 0 ? (
        <p className="page-quiet">{profile.name} hasn't published a Game yet.</p>
      ) : (
        <ul className="library-cards site-rows">
          {profile.games.map((game) => (
            <LibraryRow key={game.id} game={game} />
          ))}
        </ul>
      )}
    </>
  );
}
