// Reporting a problem (story 39): a link that opens an email to the owner, on a Game's page and at
// every page's foot. The site sends and stores nothing: the report is the email.
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { LibraryEntry } from "../library/library-api.js";
import { GameShown } from "./LibraryGamePage.js";
import { PageShell } from "./PageShell.js";
import { PrivacyPage } from "./PrivacyPage.js";
import { reportAddress } from "./site-parts.js";

const GAME: LibraryEntry = {
  id: "g7Qk2",
  playId: "g7Qk2",
  title: 'Hot & "Cold" Takes?',
  players: { min: 3, max: 8 },
  description: "",
  creator: "ada",
  creatorAvatar: { head: 2, eyes: 1, mouth: 0, brows: 3, nose: 1, face: 5, background: 2 },
  madeBy: "Uploaded",
  publishedAt: 1,
  votes: 0,
  plays: 0,
};

/** The address a link on the page leads to, by the words of the link. */
function linkTo(html: string, words: string): URL {
  const href = new RegExp(`<a[^>]*href="([^"]*)"[^>]*>${words}</a>`).exec(html)?.[1];
  if (href === undefined) throw new Error(`no link "${words}" in ${html}`);
  return new URL(href.replaceAll("&amp;", "&"));
}

/** What a reader sees with no mail program: the page's words outside any link. */
const outsideLinks = (html: string) => html.replace(/<a[\s\S]*?<\/a>/g, "");

test("a report is an email to the owner, and a mail program can read back the whole subject whatever the Game is called", () => {
  const plain = new URL(reportAddress());
  expect(plain.protocol).toBe("mailto:");
  expect(plain.pathname).toBe("hello@boilergames.party");
  expect(plain.searchParams.get("subject")).toBe("A problem on BoilerGames");

  const about = new URL(reportAddress(GAME));
  expect(about.pathname).toBe("hello@boilergames.party");
  expect(about.searchParams.get("subject")).toBe('A problem with the Game Hot & "Cold" Takes?');
  expect(about.searchParams.get("body")).toContain("g7Qk2");
  expect(reportAddress(GAME)).not.toMatch(/[ "\n+]/);
});

test("every page's foot has Report a problem, with the address written out beside the link", () => {
  for (const foot of ["wide", "close"] as const) {
    const html = renderToStaticMarkup(<PageShell foot={foot}>Hello</PageShell>);
    const footer = /<footer[\s\S]*<\/footer>/.exec(html)?.[0] ?? "";
    expect(linkTo(footer, "Report a problem").pathname).toBe("hello@boilergames.party");
    expect(outsideLinks(footer)).toContain("hello@boilergames.party");
  }
});

test("a Game's page has its own Report a problem, and the email's subject names the Game", () => {
  const html = renderToStaticMarkup(<GameShown game={GAME} />);
  const link = linkTo(html, "Report a problem with this Game");
  expect(link.pathname).toBe("hello@boilergames.party");
  expect(link.searchParams.get("subject")).toContain('Hot & "Cold" Takes?');
  expect(outsideLinks(html)).toContain("hello@boilergames.party");
});

test("the privacy page says a report is an email, and that the site keeps nothing about one", () => {
  const html = renderToStaticMarkup(<PrivacyPage />);
  expect(html).toContain("Report a problem");
  expect(html).toMatch(/opens an email to hello@boilergames\.party/);
  expect(html).toMatch(/The site keeps nothing about a report/);
});
