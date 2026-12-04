/**
 * Thinning a drawing to a drawing pad's `maxPoints`, as the pad does when it sends one. The Engine
 * doesn't thin: it turns away a drawing over the limit (offers.ts), so a phone that skipped this
 * gets nothing through. Kept out of `@boilergames/sdk/v1`: a Game never needs it.
 */
import type { Drawing, Stroke } from "./kit.js";

/** How many points a drawing holds, all strokes together. */
export function countPoints(drawing: Drawing): number {
  let total = 0;
  for (const stroke of drawing.strokes) total += Math.floor(stroke.points.length / 2);
  return total;
}

/**
 * `drawing` with at most `most` points. A drawing within it is returned as it is. Otherwise every
 * stroke keeps its first and last point, and the points between are shared out by how many each
 * stroke had, evenly spread along it, so the shape barely changes. With `most` at least two per
 * stroke (LEAST_MAX_POINTS) no stroke is lost; below that, strokes are dropped from the last drawn.
 */
export function thinDrawing(drawing: Drawing, most: number): Drawing {
  if (countPoints(drawing) <= most) return drawing;
  let strokes = drawing.strokes;
  const ends = (list: readonly Stroke[]) => list.reduce((sum, stroke) => sum + Math.min(2, stroke.points.length / 2), 0);
  while (strokes.length > 0 && ends(strokes) > most) strokes = strokes.slice(0, -1);
  const spare = most - ends(strokes);
  const between = strokes.reduce((sum, stroke) => sum + Math.max(0, stroke.points.length / 2 - 2), 0);
  return {
    strokes: strokes.map((stroke) => {
      const count = stroke.points.length / 2;
      if (count <= 2) return stroke;
      const keep = 2 + Math.floor(((count - 2) * spare) / between);
      if (keep >= count) return stroke;
      const points: number[] = [];
      for (let i = 0; i < keep; i++) {
        const at = Math.round((i * (count - 1)) / (keep - 1));
        points.push(stroke.points[at * 2]!, stroke.points[at * 2 + 1]!);
      }
      return { ...stroke, points };
    }),
  };
}
