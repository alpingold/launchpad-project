// The line at the top of a page (site-parts.tsx, SiteNav): who is signed in (their Avatar and name lead to /account), with sign out; or a way to sign in.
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
    <p className="account-line">
      Signed in as{" "}
      <a className="site-creator" href="/account">
        <AvatarDrawn avatar={me.avatar} />
        <strong>{me.displayName}</strong>
      </a>{" "}
      <a href="/my/games">My Games</a>{" "}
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
    </p>
  );
}
