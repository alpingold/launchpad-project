// The site's own three typefaces (fonts.css here) are served by the site itself: every weight
// pages.css asks for has a face, every face has its file, and no face names another host.
import { existsSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

const fonts = readFileSync(new URL("./fonts.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const pages = readFileSync(new URL("./pages.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

const faces = [...fonts.matchAll(/@font-face\s*\{([^}]*)\}/g)].map(([, body = ""]) => ({
  family: /font-family:\s*"([^"]+)"/.exec(body)?.[1],
  weight: Number(/font-weight:\s*(\d+)/.exec(body)?.[1]),
  src: /src:\s*([^;]+);/.exec(body)?.[1] ?? "",
  display: /font-display:\s*(\w+)/.exec(body)?.[1],
}));

/** The typeface a variable of pages.css names first. */
const first = (variable: string) => new RegExp(`${variable}:\\s*"([^"]+)"`).exec(pages)?.[1];
/** Every weight pages.css writes in a `font:` shorthand that uses `variable`. */
const weightsWith = (variable: string) => [...new Set([...pages.matchAll(new RegExp(`font:\\s*(\\d+)[^;]*var\\(${variable}\\)`, "g"))].map((m) => Number(m[1])))].sort();

test("each of the site's three typefaces has a face for every weight the site's styles ask for", () => {
  const have = (family: string | undefined) =>
    faces
      .filter((face) => face.family === family)
      .map((face) => face.weight)
      .sort();
  expect(first("--site-display")).toBe("Big Shoulders Display");
  expect(first("--site-body")).toBe("Instrument Sans");
  expect(first("--site-hand")).toBe("Permanent Marker");
  expect(have("Big Shoulders Display")).toEqual(weightsWith("--site-display"));
  // Text also sits at the default weight, 400.
  expect(have("Instrument Sans")).toEqual([...new Set([400, ...weightsWith("--site-body")])].sort());
  // A Player's name has one weight.
  expect(have("Permanent Marker")).toEqual([400]);
});

test("every face is a woff2 file the site serves itself, and text shows before it arrives", () => {
  expect(faces.length).toBe(6);
  for (const face of faces) {
    const file = /^url\("\/fonts\/([a-z0-9-]+\.woff2)"\) format\("woff2"\)$/.exec(face.src.trim())?.[1];
    expect(file, face.src).toBeDefined();
    expect(existsSync(new URL(`../../public/fonts/${file}`, import.meta.url)), file).toBe(true);
    expect(face.display).toBe("swap");
  }
  expect(fonts).not.toMatch(/https?:|\/\//);
});

test("each typeface's licence is beside its files", () => {
  for (const name of ["big-shoulders-display", "instrument-sans", "permanent-marker"]) {
    expect(existsSync(new URL(`../../public/fonts/LICENSE-${name}.txt`, import.meta.url)), name).toBe(true);
  }
});
