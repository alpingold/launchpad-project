// The site's own styles (pages.css) can be restyled in one place: each colour is written once, as a
// variable at the top, and no size is written twice in the rules below it.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const css = readFileSync(new URL("./pages.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const variables = /:root\s*\{[^}]*\}/.exec(css)?.[0] ?? "";
const rules = css.replace(variables, "");

const COLOUR = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g;
const SIZE = /(?<![\w.#-])\d*\.?\d+(?:px|em|rem|vw|vh)\b/g;

const writtenTwice = (found: readonly string[]) => [...new Set(found.filter((value, index) => found.indexOf(value) !== index))];

test("the site's colours are variables: none is written in a rule, and none is written twice", () => {
  expect(variables).not.toBe("");
  expect(rules.match(COLOUR) ?? []).toEqual([]);
  expect(writtenTwice(variables.match(COLOUR) ?? [])).toEqual([]);
});

test("no size is written in more than one of the site's rules: a size used twice is a variable", () => {
  expect(writtenTwice(rules.match(SIZE) ?? [])).toEqual([]);
});
