/**
 * What a screen reader calls the things in a View that have no words of their own: a drawing pad's
 * pens, and the shapes of a picture a Player can tap. A Game gives a pen only a colour's code and a
 * shape only its outline, so the names are worked out here, from what a person looking would say:
 * "red", "Hearts" (the label written on the shape), "square, row 2, column 3".
 */
import type { Shape } from "@boilergames/sdk/v1";

/** A colour's code as red, green and blue, each from 0 to 1. Takes "#rgb", "#rrggbb" and either with see-through on the end. */
function channels(hex: string): [number, number, number] {
  const digits = hex.replace(/^#/, "");
  const long = digits.length < 6 ? [...digits].map((digit) => digit + digit).join("") : digits;
  const part = (at: number) => (Number.parseInt(long.slice(at, at + 2), 16) || 0) / 255;
  return [part(0), part(2), part(4)];
}

/** Where each named colour starts on the colour wheel, in degrees. */
const HUES: readonly (readonly [number, string])[] = [
  [0, "red"],
  [15, "orange"],
  [45, "yellow"],
  [70, "green"],
  [165, "teal"],
  [200, "blue"],
  [255, "purple"],
  [290, "pink"],
  [345, "red"],
];

/** A plain name for a colour: "red", "dark blue", "grey". */
export function colourName(hex: string): string {
  const [r, g, b] = channels(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const light = (max + min) / 2;
  const spread = max - min;
  if (light < 0.1) return "black";
  if (light > 0.95) return "white";
  const strength = spread / (1 - Math.abs(2 * light - 1));
  if (strength < 0.15) return light < 0.3 ? "dark grey" : light > 0.7 ? "light grey" : "grey";
  const turn = max === r ? ((g - b) / spread) % 6 : max === g ? (b - r) / spread + 2 : (r - g) / spread + 4;
  const hue = (turn * 60 + 360) % 360;
  const name = HUES.findLast(([from]) => hue >= from)?.[1] ?? "red";
  // A dark orange is what people call brown.
  if (name === "orange" && light < 0.4) return "brown";
  return light < 0.2 ? `dark ${name}` : light > 0.8 ? `light ${name}` : name;
}

/** A name for each pen, in order. Two pens of one colour are told apart by a number: "black", "black 2". */
export function penNames(colours: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return colours.map((colour) => {
    const name = colourName(colour);
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return count === 1 ? name : `${name} ${count}`;
  });
}

interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** The box round a shape, where its fields say (a path's curve isn't worked out, and a label has no size). */
function boxOf(shape: Shape<unknown>): Box | null {
  switch (shape.shape) {
    case "rect":
      return { left: shape.x, top: shape.y, right: shape.x + shape.width, bottom: shape.y + shape.height };
    case "circle":
      return { left: shape.x - shape.r, top: shape.y - shape.r, right: shape.x + shape.r, bottom: shape.y + shape.r };
    case "line":
      return { left: Math.min(shape.x1, shape.x2), top: Math.min(shape.y1, shape.y2), right: Math.max(shape.x1, shape.x2), bottom: Math.max(shape.y1, shape.y2) };
    case "polygon": {
      const xs = shape.points.filter((_, at) => at % 2 === 0);
      const ys = shape.points.filter((_, at) => at % 2 === 1);
      if (xs.length === 0 || ys.length === 0) return null;
      return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
    }
    case "path":
    case "label":
      return null;
  }
}

/** What kind of thing a shape is, in a word, and what makes another shape "like" it: its kind and, where it has one, its size. */
function kindOf(shape: Shape<unknown>): { readonly word: string; readonly like: string } {
  switch (shape.shape) {
    case "rect":
      return { word: shape.width === shape.height ? "square" : "rectangle", like: `rect ${shape.width} ${shape.height}` };
    case "circle":
      return { word: "circle", like: `circle ${shape.r}` };
    case "line":
      return { word: "line", like: "line" };
    default:
      return { word: "shape", like: shape.shape };
  }
}

/** The colour a shape is seen by, when the Game gave it one of its own (a Look's colour has no name a Player knows). */
function colourOf(shape: Shape<unknown>): string | null {
  const colour = shape.shape === "line" ? (shape.stroke ?? shape.fill) : shape.fill;
  return colour !== undefined && colour.startsWith("#") ? colourName(colour) : null;
}

const middle = (box: Box) => ({ x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 });

/** The different values in a list, smallest first. */
const steps = (values: readonly number[]) => [...new Set(values)].sort((a, b) => a - b);

/**
 * A name for each shape of a picture that can be tapped (null for the others), in the picture's
 * order. In turn: what the shape says, if it is a label; what a label written on it says; else its
 * colour and kind, with its place among the shapes like it (a board's squares by row and column,
 * counted over the whole board).
 */
export function shapeNames(shapes: readonly Shape<unknown>[]): (string | null)[] {
  const names = shapes.map((shape, at): string | null => {
    if (shape.action === undefined) return null;
    if (shape.shape === "label") return shape.text;
    const box = boxOf(shape);
    if (box !== null) {
      // Drawn after the shape, so on top of it, and sitting inside it.
      const written = shapes.slice(at + 1).find((other) => other.shape === "label" && other.x >= box.left && other.x <= box.right && other.y >= box.top && other.y <= box.bottom);
      if (written?.shape === "label" && written.text.trim() !== "") return written.text;
    }
    const kind = kindOf(shape);
    const colour = colourOf(shape);
    const what = colour === null ? kind.word : `${colour} ${kind.word}`;
    if (box === null) return what;
    // The shapes like this one, tappable or not: a board keeps its rows and columns as its squares are taken.
    const peers = shapes.filter((other) => kindOf(other).like === kind.like).map(boxOf).filter((other) => other !== null).map(middle);
    const rows = steps(peers.map((peer) => peer.y));
    const columns = steps(peers.map((peer) => peer.x));
    const row = rows.indexOf(middle(box).y) + 1;
    const column = columns.indexOf(middle(box).x) + 1;
    if (rows.length > 1 && columns.length > 1) return `${what}, row ${row}, column ${column}`;
    if (rows.length > 1) return `${what}, ${row} of ${rows.length}`;
    return columns.length > 1 ? `${what}, ${column} of ${columns.length}` : what;
  });
  // Any that still share a name are counted in the picture's order.
  const shared = new Map<string, number>();
  for (const name of names) if (name !== null) shared.set(name, (shared.get(name) ?? 0) + 1);
  const counted = new Map<string, number>();
  return names.map((name) => {
    const total = name === null ? 0 : (shared.get(name) ?? 0);
    if (name === null || total < 2) return name;
    const count = (counted.get(name) ?? 0) + 1;
    counted.set(name, count);
    return `${name}, ${count} of ${total}`;
  });
}
