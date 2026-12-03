import type { ReactNode } from "react";
import { ReportProblem, SiteNav } from "./site-parts.js";

/**
 * The one shell every page of the site sits in: the link back to where the visitor came from, the
 * page's name, what the page shows, and the foot. A page says what goes in each; how they are laid
 * out and styled is decided here and in pages.css, so a restyle changes one place.
 *
 * With `nav`, the page has the site's top bar (its name, the Library, who is signed in), and below
 * it what the page shows, in one column. The Room's own pages (the Screen, a phone) have no bar.
 *
 * A Match is not a page: on the Screen and on a phone it fills the window in its Game's own Look.
 */
export function PageShell({
  name,
  nav = false,
  width = "wide",
  back,
  title,
  foot = "wide",
  homeInFoot = false,
  children,
}: {
  /** The page's own class, beside "page": what its styles and the browser tests find it by. */
  name?: string;
  /** Whether the site's top bar is drawn above the page. */
  nav?: boolean;
  /** Under the top bar: "narrow" for a page that is mostly words or one form, set in a column in the middle. */
  width?: "wide" | "narrow";
  /** Where the link at the top leads, and what it says. */
  back?: { to: string; label: string };
  /** The page's heading, when it comes straight after the link back. */
  title?: ReactNode;
  /**
   * "wide": the foot's line runs the page's full width, set off from the content.
   * "close": it sits right under the content, on a Room's pages (the Screen's Lobby, a phone).
   * "none": a page that only says one thing while it waits.
   */
  foot?: "wide" | "close" | "none";
  /** A quiet link to the home page, first in the foot: for the Screen's Lobby, which has no top bar. */
  homeInFoot?: boolean;
  children?: ReactNode;
}) {
  const top = (
    <>
      {back === undefined ? null : (
        <p className="page-back">
          <a href={back.to}>{back.label}</a>
        </p>
      )}
      {title === undefined ? null : <h1>{title}</h1>}
      {children}
    </>
  );
  return (
    <main className={["page", nav ? "page-site" : null, name].filter(Boolean).join(" ")}>
      {nav ? (
        <>
          <SiteNav />
          <div className={width === "narrow" ? "page-main page-narrow" : "page-main"}>{top}</div>
        </>
      ) : (
        top
      )}
      {foot === "none" ? null : (
        <footer className={foot === "close" ? "site-foot site-foot-close" : "site-foot"}>
          {homeInFoot ? <a href="/">Home</a> : null}
          <a href="/privacy">Privacy</a>
          <ReportProblem />
        </footer>
      )}
    </main>
  );
}
