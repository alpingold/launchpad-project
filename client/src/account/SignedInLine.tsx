// The line at the top of a page (site-parts.tsx, SiteNav): who is signed in (their Avatar and name lead to /account), with sign out; or a way to sign in.
// On a phone, "Signed in as" and Sign out are left out, so the bar takes two rows: signing out is on the account's page.
// An account that has no display name yet is sent to pick one.
import { useEffect, useState } from "react";
import { AvatarDrawn } from "../avatar/Avatar.js";
import { signOut, whoIsSignedIn, type Me } from "./account-api.js";

const NAME_PAGE = "/sign-in/name";

export function SignedInLine() {
  // undefined: not known yet (or the server couldn't be asked): nothing is shown.
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  useEffect(() => {
    void whoIsSignedIn().then((found) => {
      // An account with no display name yet picks one first. On that page itself, the line stays empty.
      if (found?.displayName === null) return location.pathname === NAME_PAGE ? undefined : location.assign(NAME_PAGE);
      setMe(found);
    });
  }, []);
  if (me === undefined) return <p className="account-line" aria-hidden="true" />;
  if (me === null) {
    return (
      <p className="account-line">
        <a className="site-nav-box" href="/sign-in">
          Sign in<span className="site-wide-only"> to make a Game</span>
        </a>
      </p>
    );
  }
  return (
    <p className="account-line account-line-member">
      <span className="site-wide-only">Signed in as </span>
      <a className="site-creator" href="/account">
        <AvatarDrawn avatar={me.avatar} />
        <strong>{me.displayName}</strong>
      </a>{" "}
      <a href="/my/games">My Games</a>{" "}
      <span className="site-wide-only">
        <button
          type="button"
          className="page-link"
          onClick={() => {
            void signOut().then((done) => {
              if (done.ok) setMe(null);
            });
          }}
        >
          Sign out
        </button>
      </span>
    </p>
  );
}
