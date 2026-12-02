import type { ReactNode } from "react";

/**
 * A page's notice: the one line that says something went wrong, or that something waits on the
 * visitor. With nothing to say (null), nothing is drawn, so a page writes
 * `<Notice role="alert">{error}</Notice>` and no test of its own. `role` says how a screen reader
 * treats it: "alert" is read out at once, "status" when the reader is next quiet.
 */
export function Notice({ role, children }: { role?: "alert" | "status" | "note"; children: ReactNode }) {
  if (children === null || children === undefined) return null;
  return (
    <p className="page-notice" role={role}>
      {children}
    </p>
  );
}
