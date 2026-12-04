// Thinning a drawing to a drawing pad's maxPoints: what the pad sends, and what the Engine then accepts.
import { describe, expect, test } from "vitest";
import type { Drawing, Stroke } from "./kit.js";
import { countPoints, thinDrawing } from "./thin.js";
import { LEAST_MAX_POINTS, MAX_DRAWING_POINTS, MAX_STROKES } from "./validate.js";

/** A stroke of `count` points along a line, each point different. */
const stroke = (count: number, from = 0): Stroke => ({
  color: "#000000",
  width: 8,
  points: Array.from({ length: count }, (_, i) => [(from + i) % 1001, i % 1001]).flat(),
});
const ends = (s: Stroke) => [s.points.slice(0, 2), s.points.slice(-2)];

describe("thinDrawing", () => {
  test("leaves a drawing within the limit exactly as it is", () => {
    const drawing: Drawing = { strokes: [stroke(300), stroke(100)] };
    expect(thinDrawing(drawing, 400)).toBe(drawing);
  });

  test("brings a drawing over the limit to it, every stroke kept with both its ends", () => {
    const drawing: Drawing = { strokes: [stroke(1_500), stroke(400), stroke(90), stroke(10)] };
    const thinned = thinDrawing(drawing, 800);
    expect(countPoints(thinned)).toBeLessThanOrEqual(800);
    expect(countPoints(thinned)).toBeGreaterThan(790);
    expect(thinned.strokes).toHaveLength(4);
    thinned.strokes.forEach((s, i) => {
      expect(ends(s)).toEqual(ends(drawing.strokes[i]!));
      expect(s.color).toBe(drawing.strokes[i]!.color);
      expect(s.width).toBe(drawing.strokes[i]!.width);
    });
    // Shared by length: the long stroke keeps the most.
    const counts = thinned.strokes.map((s) => s.points.length / 2);
    expect(counts[0]).toBeGreaterThan(counts[1]!);
    expect(counts[1]).toBeGreaterThan(counts[2]!);
  });

  test("keeps points in order, each one taken from the stroke, none twice", () => {
    const original = stroke(1_000);
    const [thinned] = thinDrawing({ strokes: [original] }, 400).strokes;
    const xs = thinned!.points.filter((_, i) => i % 2 === 0);
    for (let i = 1; i < xs.length; i++) expect(xs[i]).toBeGreaterThan(xs[i - 1]!);
    expect(xs).toHaveLength(400);
  });

  test("at the lowest limit, the most strokes a drawing holds all survive, dots and two-point strokes untouched", () => {
    const strokes = Array.from({ length: MAX_STROKES }, (_, i) => (i % 3 === 0 ? stroke(1) : i % 3 === 1 ? stroke(2) : stroke(9, i)));
    const drawing: Drawing = { strokes };
    expect(countPoints(drawing)).toBeGreaterThan(LEAST_MAX_POINTS);
    const thinned = thinDrawing(drawing, LEAST_MAX_POINTS);
    expect(thinned.strokes).toHaveLength(MAX_STROKES);
    expect(countPoints(thinned)).toBeLessThanOrEqual(LEAST_MAX_POINTS);
    thinned.strokes.forEach((s, i) => {
      if (i % 3 !== 2) expect(s).toBe(strokes[i]);
      else expect(ends(s)).toEqual(ends(strokes[i]!));
    });
  });

  test("the fullest drawing a pad sends fits any limit a Game may set", () => {
    const full: Drawing = { strokes: Array.from({ length: 10 }, (_, i) => stroke(MAX_DRAWING_POINTS / 10, i)) };
    for (let most = LEAST_MAX_POINTS; most <= MAX_DRAWING_POINTS; most += 50) {
      expect(countPoints(thinDrawing(full, most)), `limit ${most}`).toBeLessThanOrEqual(most);
    }
  });

  test("below two points a stroke, it drops the last strokes drawn rather than go over", () => {
    const thinned = thinDrawing({ strokes: [stroke(50), stroke(50), stroke(50)] }, 5);
    expect(countPoints(thinned)).toBeLessThanOrEqual(5);
    expect(thinned.strokes).toHaveLength(2);
  });
});
