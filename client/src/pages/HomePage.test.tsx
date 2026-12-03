// The home page's shelf: the first few Games of the Library's list, in the Library's order.
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { LibraryEntry } from "../library/library-api.js";
import { HomePage, Shelf } from "./HomePage.js";

const game = (title: string, extra: Partial<LibraryEntry> = {}): LibraryEntry => ({
  id: title.toLowerCase().replace(/\W+/g, "-"),
  playId: title,
  title,
  players: { min: 3, max: 8 },
  description: "",
  creator: null,
  creatorAvatar: null,
  madeBy: "Official",
  publishedAt: null,
  votes: 0,
  plays: 0,
  ...extra,
});

/** What the page says, without its tags. */
const words = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
/** The titles on the shelf, in the order shown. */
const titles = (html: string) => [...html.matchAll(/class="home-card-title"[^>]*>([^<]+)</g)].map((found) => found[1]);

test("the shelf shows the first four Games in the Library's order, which is the order the site sends the list in", () => {
  // As the site sends it: most Votes, then most counted plays, then A to Z (server/src/library.ts).
  const html = renderToStaticMarkup(
    <Shelf entries={[game("Doodles", { votes: 3, plays: 1 }), game("Zinnia", { votes: 3 }), game("Sum It Up", { plays: 2 }), game("Allotments"), game("Best Word"), game("Quips")]} />,
  );
  expect(titles(html)).toEqual(["Doodles", "Zinnia", "Sum It Up", "Allotments"]);
});

test("the shelf says how many Games the Library has, on its link to the rest", () => {
  const html = renderToStaticMarkup(<Shelf entries={[game("A"), game("B"), game("C"), game("D"), game("E"), game("F")]} />);
  expect(html).toContain('<a href="/library">See all 6 Games in the Library</a>');
  expect(renderToStaticMarkup(<Shelf entries={[game("A")]} />)).toContain('<a href="/library">See the 1 Game in the Library</a>');
});

test("each Game on the shelf links to its page and says who made it, how, and for how many", () => {
  const html = renderToStaticMarkup(
    <Shelf entries={[game("Allotments"), game("Liar's Lecture", { creator: "Wren Halloway", creatorAvatar: { head: 2, eyes: 1, mouth: 0, brows: 3, nose: 1, face: 5, background: 2 }, madeBy: "AI-made", players: { min: 4, max: 10 } }), game("Dorm Detective", { creator: "quietkazoo", creatorAvatar: { head: 2, eyes: 1, mouth: 0, brows: 3, nose: 1, face: 5, background: 2 }, madeBy: "Uploaded" })]} />,
  );
  expect(html).toContain('href="/library/allotments"');
  const said = words(html);
  expect(said).toContain("Allotments 3 to 8 players made by BoilerGames Official");
  expect(said).toContain("Liar&#x27;s Lecture 4 to 10 players made by Wren Halloway AI-made");
  expect(said).toContain("Dorm Detective 3 to 8 players made by quietkazoo Uploaded");
});

test("with no Games published the shelf shows nothing, and the page still has both ways in", () => {
  expect(renderToStaticMarkup(<Shelf entries={[]} />)).toBe("");
  const page = renderToStaticMarkup(<HomePage />);
  expect(page).not.toContain("From the Library");
  expect(page).toContain('href="/screen"');
  expect(page).toContain('aria-label="Room Code"');
});

test("the home page has what a phone needs: joining, and for a Host the advice to use a laptop with a way to open a Room anyway", () => {
  const page = renderToStaticMarkup(<HomePage />);
  expect(words(page)).toContain("Do this on the laptop that is plugged into the TV, not on a phone.");
  expect(page).toMatch(/<a [^>]*href="\/screen"[^>]*>.*Open a Room here anyway/);
});

test("the Join card tells a Player that no account is needed, at every width", () => {
  const page = renderToStaticMarkup(<HomePage />);
  // A plain line, with no narrow-only or wide-only class around it.
  expect(page).toContain("<p>Type the Room Code from the Screen. No account needed.</p>");
});
