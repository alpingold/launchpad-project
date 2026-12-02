// A colour for each Player: the site gives each Seat one of 16, by the Seat's number alone.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { seatColour } from "./seat-colour.js";

/** The 16 Seat colours as the approved mockups list them, Seat 1 first. */
const MOCKUP = ["#ffd21f", "#ff5d93", "#49e08c", "#5cb6ff", "#ff8a2b", "#f3eee2", "#b89cff", "#2fd6cf", "#ff6a55", "#c3e63c", "#a8dcff", "#e884f0", "#ffb88a", "#a5f0c5", "#d9a441", "#ffb3c7"];

const css = readFileSync(new URL("./pages.css", import.meta.url), "utf8");
/** What a variable of pages.css holds, following one variable to another. */
function variable(name: string): string {
  const value = new RegExp(`${name}:\\s*([^;]+);`).exec(css)?.[1]?.trim() ?? "";
  const other = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
  return other === undefined ? value : variable(other);
}

test("each of the 16 Seat numbers has its own colour, the mockups' 16 in their order", () => {
  const colours = Array.from({ length: 16 }, (_, index) => variable(/var\((--[\w-]+)\)/.exec(seatColour(index + 1))![1]!));
  expect(colours).toEqual(MOCKUP);
  expect(new Set(colours).size).toBe(16);
});
