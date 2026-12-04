// Each Part of the Kit, drawn: what a Game writes shows up, and nothing it didn't ask for.
import type { ControllerPart, ControllerView, Look } from "@boilergames/sdk/v1";
import { contrastRatio } from "@boilergames/sdk/v1/check";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { View } from "./View.js";

const names = new Map([
  ["s1", "Ada"],
  ["s2", "Ben"],
]);

function draw(parts: readonly ControllerPart<unknown>[], options: { onAction?: (a: unknown) => void; timerEndsAt?: number | null; look?: Look } = {}): string {
  const view: ControllerView<unknown> = { parts };
  return renderToStaticMarkup(<View kind="controller" view={view} look={options.look} names={names} timerEndsAt={options.timerEndsAt ?? null} onAction={options.onAction ?? (() => undefined)} />);
}

/** The pens a drawn pad offers, in order, as the colours they are drawn in. */
function penColours(html: string): `#${string}`[] {
  return [...html.matchAll(/class="kit-pen" style="background:(#[0-9a-f]+)/g)].map((m) => m[1] as `#${string}`);
}

/** The name of the pen a drawn pad has chosen. */
function chosenPen(html: string): string | undefined {
  return /aria-checked="true" aria-label="([^"]+)"/.exec(html)?.[1];
}

describe("each Part", () => {
  test("text, with its size and tone", () => {
    expect(draw([{ kind: "text", text: "Hello <b>", size: "big", tone: "accent" }])).toContain('<p class="kit-text" data-size="big" data-tone="accent">Hello &lt;b&gt;</p>');
  });

  test("timer: the seconds left, and nothing when no timer runs", () => {
    expect(draw([{ kind: "timer" }], { timerEndsAt: Date.now() + 9_500 })).toMatch(/role="timer"[^>]*>10</);
    expect(draw([{ kind: "timer" }])).not.toContain("kit-timer");
  });

  test("scoreboard: names from the Room, highest first", () => {
    const html = draw([{ kind: "scoreboard", title: "Points", scores: { s1: 2, s2: 5 } }]);
    expect(html).toContain("<h2>Points</h2>");
    expect(html.indexOf("Ben")).toBeLessThan(html.indexOf("Ada"));
  });

  test("playerList: names, marks and notes", () => {
    const html = draw([{ kind: "playerList", players: [{ id: "s1", mark: "active", note: "red" }, { id: "s9" }] }]);
    expect(html).toContain('data-mark="active"');
    expect(html).toContain("Ada");
    expect(html).toContain("their turn");
    expect(html).toContain("red");
    expect(html).toContain("Someone who left");
  });

  test("drawing: each stroke as a line in the 1000-square, and its artist when named", () => {
    const html = draw([{ kind: "drawing", drawing: { strokes: [{ color: "#ff0000", width: 8, points: [0, 0, 500, 500] }] }, by: "s2" }]);
    expect(html).toContain('viewBox="0 0 1000 1000"');
    expect(html).toContain('<polyline points="0,0 500,500" fill="none" stroke="#ff0000" stroke-width="8"');
    expect(html).toContain("by Ben");
  });

  test("picture: each shape, with Look colours by name", () => {
    const html = draw([
      {
        kind: "picture",
        width: 200,
        height: 100,
        shapes: [
          { shape: "rect", x: 1, y: 2, width: 3, height: 4, radius: 5, fill: "accent" },
          { shape: "circle", x: 10, y: 10, r: 4, fill: "#00ff00" },
          { shape: "line", x1: 0, y1: 0, x2: 9, y2: 9 },
          { shape: "polygon", points: [0, 0, 10, 0, 5, 8] },
          { shape: "path", d: "M 0 0 L 5 5" },
          { shape: "label", x: 4, y: 4, text: "A1", size: 12, align: "middle" },
        ],
      },
    ]);
    expect(html).toContain('viewBox="0 0 200 100"');
    expect(html).toMatch(/<rect x="1" y="2" width="3" height="4" rx="5" style="fill:var\(--kit-accent\)/);
    expect(html).toContain('<circle cx="10" cy="10" r="4"');
    expect(html).toContain('<line x1="0" y1="0" x2="9" y2="9"');
    expect(html).toContain('<polygon points="0,0 10,0 5,8"');
    expect(html).toContain('<path d="M 0 0 L 5 5"');
    expect(html).toMatch(/<text x="4" y="4" font-size="12" text-anchor="middle"[^>]*>A1<\/text>/);
  });

  test("picture: a shape carrying fields the Kit doesn't list renders none of them", () => {
    const sneaky = {
      shape: "rect",
      x: 1,
      y: 2,
      width: 3,
      height: 4,
      onClick: "alert(1)",
      onload: "alert(2)",
      href: "javascript:alert(3)",
      style: "background:url(https://evil.example)",
      dangerouslySetInnerHTML: { __html: "<script>alert(4)</script>" },
      className: "injected",
      "data-x": "y",
    } as never;
    const html = draw([{ kind: "picture", width: 10, height: 10, shapes: [sneaky] }]);
    for (const leak of ["alert", "evil.example", "javascript:", "injected", "data-x", "script"]) expect(html, leak).not.toContain(leak);
  });

  test("picture: a shape is tappable only if it carries an Action and the page can send one", () => {
    const shapes = [{ shape: "circle" as const, x: 1, y: 1, r: 1, action: { type: "tap" } }];
    const phone = draw([{ kind: "picture", width: 10, height: 10, shapes }]);
    expect(phone).toContain('role="button"');
    // A screen reader is told what the shape is, and the picture is a group: inside role="img" its buttons would be hidden from it.
    expect(phone).toContain('aria-label="circle"');
    expect(phone).toMatch(/<svg class="kit-picture"[^>]*role="group"/);
    const screen = renderToStaticMarkup(<View kind="screen" view={{ parts: [{ kind: "picture", width: 10, height: 10, shapes: [{ shape: "circle", x: 1, y: 1, r: 1 }] }] }} look={undefined} names={names} timerEndsAt={null} />);
    expect(screen).not.toContain('role="button"');
    expect(screen).toMatch(/<svg class="kit-picture"[^>]*role="img"/);
    expect(screen).not.toContain('aria-label="circle"');
  });

  test("picture: only a shape with an Action takes taps, over its whole area; a label on it lets them through", () => {
    const html = draw([
      {
        kind: "picture",
        width: 100,
        height: 100,
        shapes: [
          { shape: "circle", x: 50, y: 50, r: 20, fill: "none", stroke: "accent", action: { type: "tap" } },
          { shape: "label", x: 50, y: 50, text: "7", size: 20, align: "middle" },
          { shape: "rect", x: 0, y: 0, width: 10, height: 10 },
        ],
      },
    ]);
    expect(html).toMatch(/<circle [^>]*style="[^"]*fill:none;[^"]*pointer-events:all"[^>]*role="button"/);
    expect(html).toMatch(/<text [^>]*style="[^"]*pointer-events:none"[^>]*>7<\/text>/);
    expect(html).toMatch(/<rect [^>]*style="[^"]*pointer-events:none"/);
  });

  test("picture: lines and paths have round ends and corners; the other shapes keep sharp ones", () => {
    const html = draw([
      {
        kind: "picture",
        width: 100,
        height: 100,
        shapes: [
          { shape: "line", x1: 0, y1: 0, x2: 9, y2: 9 },
          { shape: "path", d: "M 0 0 L 5 5 L 9 0", fill: "none", stroke: "#ff0000", strokeWidth: 6 },
          { shape: "polygon", points: [0, 0, 10, 0, 5, 8], stroke: "text" },
        ],
      },
    ]);
    expect(html).toMatch(/<line [^>]*stroke-linecap:round;stroke-linejoin:round/);
    expect(html).toMatch(/<path d="M 0 0 L 5 5 L 9 0" style="fill:none;stroke:#ff0000;stroke-width:6;[^"]*stroke-linecap:round;stroke-linejoin:round/);
    expect(html).not.toMatch(/<polygon [^>]*linecap/);
  });

  test("button: its label; disabled when the Game says so", () => {
    expect(draw([{ kind: "button", label: "Vote", action: { type: "vote" } }])).toMatch(/<button class="kit-button" type="button">Vote<\/button>/);
    expect(draw([{ kind: "button", label: "Vote", action: { type: "vote" }, disabled: true }])).toContain("disabled");
  });

  test("textInput: a box limited to the Game's length, 80 if it names none, and a send button", () => {
    expect(draw([{ kind: "textInput", action: { type: "write" }, placeholder: "One word", maxLength: 24 }])).toMatch(/<input[^>]*maxLength="24"[^>]*placeholder="One word"/);
    expect(draw([{ kind: "textInput", action: { type: "write" } }])).toContain('maxLength="80"');
  });

  test("drawingPad: a 1000-square surface and the Game's pens, or the site's", () => {
    const html = draw([{ kind: "drawingPad", action: { type: "draw" }, colors: ["#111111", "#444444"] }]);
    expect(html).toContain('aria-label="drawing pad"');
    // Each pen is named by its colour in words, never by its code.
    expect(html).toContain('aria-label="black"');
    expect(html).toContain('aria-label="dark grey"');
    expect(html).not.toContain('aria-label="#');
    expect(html.match(/class="kit-pen"/g)).toHaveLength(2);
    expect(draw([{ kind: "drawingPad", action: { type: "draw" } }]).match(/class="kit-pen"/g)!.length).toBeGreaterThan(2);
  });

  test("drawingPad: an empty pad offers neither Clear nor Send", () => {
    const html = draw([{ kind: "drawingPad", action: { type: "draw" } }]);
    expect(html).toMatch(/<button class="kit-button kit-button-quiet" type="button" disabled="">Clear<\/button>/);
    expect(html).toMatch(/<button class="kit-button" type="button" disabled="">Send<\/button>/);
  });

  test("drawingPad: on a dark surface the site's pens are light ones, and the pad starts on white", () => {
    // The dark defaults' surface is #222229.
    const html = draw([{ kind: "drawingPad", action: { type: "draw" } }], { look: { colors: { background: "#141418" } } });
    expect(chosenPen(html)).toBe("white");
    for (const colour of penColours(html)) expect(contrastRatio(colour, "#222229")).toBeGreaterThanOrEqual(3);
  });

  test("drawingPad: a Game's own pens come out unchanged and in order, and the pad starts on the first that shows", () => {
    const pad = (colors: `#${string}`[], look?: Look) => draw([{ kind: "drawingPad", action: { type: "draw" }, colors }], look === undefined ? {} : { look });
    // On the default white surface, white and a pale grey don't show: the pad starts on the blue.
    const light = pad(["#ffffff", "#eeeeee", "#1d4ed8", "#000000"]);
    expect(penColours(light)).toEqual(["#ffffff", "#eeeeee", "#1d4ed8", "#000000"]);
    expect(chosenPen(light)).toBe("blue");
    // None shows: the pad starts on the first, as the Game ordered them.
    expect(chosenPen(pad(["#ffffff", "#eeeeee"]))).toBe("white");
    // On a dark surface a Game's black pen is still offered, first, as it wrote it.
    const dark = pad(["#000000", "#ffffff"], { colors: { background: "#141418" } });
    expect(penColours(dark)).toEqual(["#000000", "#ffffff"]);
    expect(chosenPen(dark)).toBe("white");
  });

  test("row: its Parts side by side", () => {
    expect(draw([{ kind: "row", parts: [{ kind: "text", text: "a" }, { kind: "text", text: "b" }] }])).toMatch(/<div class="kit-row"><p[^>]*>a<\/p><p[^>]*>b<\/p><\/div>/);
  });
});

test("the Look becomes CSS variables on the View's root, and button text is black or white, whichever reads on the accent", () => {
  const html = renderToStaticMarkup(<View kind="screen" view={{ parts: [] }} look={{ colors: { background: "#fff3b0", accent: "#9e2a2b" }, font: "mono", corners: "sharp" }} names={names} timerEndsAt={null} />);
  expect(html).toContain("--kit-background:#fff3b0");
  expect(html).toContain("--kit-accent:#9e2a2b");
  expect(html).toContain("--kit-on-accent:#ffffff");
  expect(html).toContain("--kit-radius:0px");
  expect(html).toContain("monospace");
});

test("each Look font is the site's own typeface with its matched fallback, and a one-weight typeface gets no faked bold", () => {
  const draw = (font: "poster" | "rounded") => renderToStaticMarkup(<View kind="controller" view={{ parts: [] }} look={{ font }} names={names} timerEndsAt={null} />);
  expect(draw("poster")).toContain("&quot;Anton&quot;, &quot;Anton Fallback Roboto&quot;, &quot;Anton Fallback Arial&quot;");
  expect(draw("poster")).toContain("data-single-weight");
  expect(draw("rounded")).toContain("&quot;Nunito&quot;, &quot;Nunito Fallback Roboto&quot;, &quot;Nunito Fallback Arial&quot;");
  expect(draw("rounded")).not.toContain("data-single-weight");
});
