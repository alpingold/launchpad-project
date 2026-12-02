import type { ReactNode } from "react";

/**
 * The one shell every page of the site sits in: the link back to where the visitor came from, the
 * page's name, what the page shows, and the foot. A page says what goes in each; how they are laid
 * out and styled is decided here and in pages.css, so a restyle changes one place.
 *
 * A Match is not a page: on the Screen and on a phone it fills the window in its Game's own Look.
 */
export function PageShell({
  name,
  back,
  title,
  foot = "wide",
  children,
}: {
  /** The page's own class, beside "page": what its styles and the browser tests find it by. */
  name?: string;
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
  children?: ReactNode;
}) {
  return (
    <main className={name === undefined ? "page" : `page ${name}`}>
      {back === undefined ? null : (
        <p>
          <a href={back.to}>{back.label}</a>
        </p>
      )}
      {title === undefined ? null : <h1>{title}</h1>}
      {children}
      {foot === "none" ? null : (
        <footer className={foot === "close" ? "site-foot site-foot-close" : "site-foot"}>
          <a href="/privacy">Privacy</a>
        </footer>
      )}
    </main>
  );
}
