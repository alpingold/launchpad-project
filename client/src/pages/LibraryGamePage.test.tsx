// A Game's page wears the Game's own Look, filled in the way a Match fills it.
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { LibraryEntry } from "../library/library-api.js";
import { GameShown } from "./LibraryGamePage.js";

const game = (extra: Partial<LibraryEntry> = {}): LibraryEntry => ({
  id: "signal-lost",
  playId: "signal-lost",
  title: "Signal Lost",
  players: { min: 2, max: 6 },
  description: "Finish the warning before the transmission cuts out.",
  creator: "noodlearm",
  madeBy: "AI-made",
  publishedAt: 1,
  plays: 90,
  ...extra,
});

/** The Look's area of the page: its opening tag, and everything from there on. */
function lookArea(html: string): { tag: string; rest: string } {
  const found = /<div class="library-game-look"[^>]*>/.exec(html);
  if (found === null) throw new Error("the page has no area in the Game's Look");
  return { tag: found[0], rest: html.slice(found.index) };
}

test("a Game with no Look gets the site's default Look: black words on the light background", () => {
  const { tag } = lookArea(renderToStaticMarkup(<GameShown game={game()} />));
  expect(tag).toContain("--kit-background:#f4f4f1");
  expect(tag).toContain("--kit-surface:#ffffff");
  expect(tag).toContain("--kit-text:#000000");
  expect(tag).toContain("--kit-accent:#1d3f91");
});

test("a Game with only a dark background colour is readable: white words, a dark surface, a bright accent", () => {
  const { tag } = lookArea(renderToStaticMarkup(<GameShown game={game({ look: { colors: { background: "#04252b" } } })} />));
  expect(tag).toContain("--kit-background:#04252b");
  expect(tag).toContain("--kit-text:#ffffff");
  expect(tag).toContain("--kit-surface:#222229");
  expect(tag).toContain("--kit-accent:#ffd166");
});

test("the Look's own colours, typeface and corners are the page's, with words on its accent that can be read", () => {
  const { tag } = lookArea(
    renderToStaticMarkup(<GameShown game={game({ look: { colors: { background: "#fff3b0", text: "#335c67", accent: "#9e2a2b" }, font: "serif", corners: "round" } })} />),
  );
  expect(tag).toContain("--kit-background:#fff3b0");
  expect(tag).toContain("--kit-text:#335c67");
  expect(tag).toContain("--kit-accent:#9e2a2b");
  expect(tag).toContain("--kit-on-accent:#ffffff");
  expect(tag).toContain("Source Serif 4");
  expect(tag).toContain("--kit-radius:22px");
});

test("everything the page says about the Game is inside its Look, the link back included", () => {
  const { rest } = lookArea(renderToStaticMarkup(<GameShown game={game()} />));
  for (const said of ['href="/library"', "Signal Lost", "Host this Game", "Finish the warning", "AI-made by noodlearm", "2 to 6", "About 90", "Report a problem with this Game"]) expect(rest).toContain(said);
});
