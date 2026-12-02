// A colour for each Player: the site gives each Seat one of 16, by the Seat's number alone.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { seatColour, seatNumber } from "./seat-colour.js";

/** The 16 Seat colours as the approved mockups list them, Seat 1 first. */
const MOCKUP = ["#ffd21f", "#ff5d93", "#49e08c", "#5cb6ff", "#ff8a2b", "#f3eee2", "#b89cff", "#2fd6cf", "#ff6a55", "#c3e63c", "#a8dcff", "#e884f0", "#ffb88a", "#a5f0c5", "#d9a441", "#ffb3c7"];

const css = readFileSync(new URL("./pages.css", import.meta.url), "utf8");
/** What a variable of pages.css holds, following one variable to another. */
function variable(name: string): string {
  const value = new RegExp(`${name}:\\s*([^;]+);`).exec(css)?.[1]?.trim() ?? "";
  const other = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
  return other === undefined ? value : variable(other);
}

test("a Seat's number is the one in its id: the first Player to join has Seat 1", () => {
  expect(seatNumber("s1")).toBe(1);
  expect(seatNumber("s12")).toBe(12);
});

test("each of the first 16 Seats has its own colour, the mockups' 16 in their order", () => {
  const colours = Array.from({ length: 16 }, (_, index) => variable(/var\((--[\w-]+)\)/.exec(seatColour(`s${index + 1}`))![1]!));
  expect(colours).toEqual(MOCKUP);
});

test("the colour comes from the Seat's number alone: the 17th Seat a Room gives out starts the 16 again", () => {
  expect(seatColour("s17")).toBe(seatColour("s1"));
  expect(seatColour("s32")).toBe(seatColour("s16"));
  expect(seatColour("s2")).not.toBe(seatColour("s1"));
});

test("a Seat whose id has no number still has one colour, the same every time", () => {
  expect(seatNumber("ada")).toBeGreaterThanOrEqual(1);
  expect(seatColour("ada")).toBe(seatColour("ada"));
  expect(seatColour("ada")).toMatch(/^var\(--site-seat-(?:[1-9]|1[0-6])\)$/);
});
