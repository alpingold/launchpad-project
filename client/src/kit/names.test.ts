// What a screen reader calls a pen and a tappable shape: a name a person would use, never a colour's code.
import type { Shape } from "@boilergames/sdk/v1";
import { expect, test } from "vitest";
import { colourName, penNames, shapeNames } from "./names.js";

test("a colour's code has a plain name", () => {
  expect(colourName("#000000")).toBe("black");
  expect(colourName("#ffffff")).toBe("white");
  expect(colourName("#808080")).toBe("grey");
  expect(colourName("#e63946")).toBe("red");
  expect(colourName("#f4a261")).toBe("orange");
  expect(colourName("#ffd21f")).toBe("yellow");
  expect(colourName("#2a9d8f")).toBe("teal");
  expect(colourName("#1d4ed8")).toBe("blue");
  expect(colourName("#7b2cbf")).toBe("purple");
  expect(colourName("#2e7d32")).toBe("green");
  expect(colourName("#ff5d93")).toBe("pink");
  expect(colourName("#6b3f1d")).toBe("brown");
  expect(colourName("#0a1a4a")).toBe("dark blue");
  expect(colourName("#a8dcff")).toBe("light blue");
  // The short form of a code, and one with see-through on the end.
  expect(colourName("#f00")).toBe("red");
  expect(colourName("#ff000080")).toBe("red");
});

test("each pen has its colour's name, and two of one colour are told apart by a number", () => {
  expect(penNames(["#000000", "#e63946", "#1d4ed8"])).toEqual(["black", "red", "blue"]);
  expect(penNames(["#111111", "#e63946", "#0b0b0b", "#101010"])).toEqual(["black", "red", "black 2", "black 3"]);
});

const act = { type: "tap" };

test("a tappable label is called what it says", () => {
  const shapes: Shape<unknown>[] = [{ shape: "label", x: 5, y: 5, text: "Roll again", size: 12, action: act }];
  expect(shapeNames(shapes)).toEqual(["Roll again"]);
});

test("a tappable shape with a label written on it is called what the label says", () => {
  const shapes: Shape<unknown>[] = [
    { shape: "rect", x: 0, y: 0, width: 100, height: 50, action: act },
    { shape: "label", x: 50, y: 25, text: "Hearts", size: 12 },
    { shape: "circle", x: 200, y: 25, r: 20, action: act },
    { shape: "label", x: 200, y: 25, text: "Spades", size: 12 },
  ];
  expect(shapeNames(shapes)).toEqual(["Hearts", null, "Spades", null]);
});

test("the squares of a board are called by their row and column, counted over the whole board, taken squares too", () => {
  // A 3 by 2 board; only two of its squares can be tapped.
  const shapes: Shape<unknown>[] = [];
  for (let row = 0; row < 2; row++) {
    for (let column = 0; column < 3; column++) {
      const free = (row === 0 && column === 2) || (row === 1 && column === 0);
      shapes.push({ shape: "rect", x: column * 100 + 5, y: row * 100 + 5, width: 90, height: 90, fill: free ? "surface" : "#e63946", ...(free ? { action: act } : {}) });
    }
  }
  expect(shapeNames(shapes)).toEqual([null, null, "square, row 1, column 3", "square, row 2, column 1", null, null]);
});

test("shapes in one line are counted along it, and a shape's own colour is said", () => {
  const shapes: Shape<unknown>[] = [
    { shape: "circle", x: 150, y: 20, r: 10, fill: "#1d4ed8", action: act },
    { shape: "circle", x: 50, y: 20, r: 10, fill: "#e63946", action: act },
    { shape: "circle", x: 100, y: 20, r: 10, fill: "#e63946", action: act },
  ];
  expect(shapeNames(shapes)).toEqual(["blue circle, 3 of 3", "red circle, 1 of 3", "red circle, 2 of 3"]);
});

test("a shape with no others like it is called by its colour and kind alone; one that can't be tapped has no name", () => {
  const shapes: Shape<unknown>[] = [
    { shape: "rect", x: 0, y: 0, width: 300, height: 200, fill: "background" },
    { shape: "rect", x: 10, y: 10, width: 80, height: 40, fill: "#2e7d32", action: act },
    { shape: "polygon", points: [0, 0, 10, 0, 5, 8], action: act },
    { shape: "line", x1: 0, y1: 0, x2: 9, y2: 9, stroke: "#ffd21f", action: act },
  ];
  expect(shapeNames(shapes)).toEqual([null, "green rectangle", "shape", "yellow line"]);
});

test("two shapes that would get the same name are told apart by a number", () => {
  const shapes: Shape<unknown>[] = [
    { shape: "path", d: "M 0 0 L 5 5", action: act },
    { shape: "path", d: "M 9 9 L 5 5", action: act },
  ];
  expect(shapeNames(shapes)).toEqual(["shape, 1 of 2", "shape, 2 of 2"]);
});
