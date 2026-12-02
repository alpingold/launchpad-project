// An Avatar: an account's face on the site, drawn from seven choices. This file is every shape and
// colour an Avatar can be made of, and the one component that draws one, at any size.
//
// The shapes are the sheet the owner approved. All of them are drawn on one square, 64 units a
// side, with the brows, eyes, nose and mouth at fixed heights (22, 31, 38 and 46) inside a box
// that every head covers. So any head takes any face, and a part never has to know the others.
//
// Features are near-black ink, 3 units thick: a pixel and a half when an Avatar is 32 pixels wide.
// Every face colour is light enough to carry that ink, and every head has an ink outline, so a
// face never vanishes into a background of the same colour.
//
// An account stores only the seven numbers (server/src/avatars.ts, which has the same count of
// each part and checks them on the way in). Nothing is uploaded, and no picture is fetched: an
// Avatar is a few SVG shapes written straight into the page.
import type { ReactNode } from "react";

/** One Avatar: for each part, which of its choices, counted from 0. */
export interface Avatar {
  readonly head: number;
  readonly eyes: number;
  readonly mouth: number;
  readonly brows: number;
  readonly nose: number;
  /** Which face colour. */
  readonly face: number;
  /** Which background colour. */
  readonly background: number;
}

export type AvatarPart = keyof Avatar;

const INK = "#14120f";
const CHALK = "#f3eee2";

/** A line of ink: a brow, a closed eye, a mouth. */
const line = { fill: "none", stroke: INK, strokeWidth: 3, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const outline = { stroke: INK, strokeWidth: 2.5, strokeLinejoin: "round" } as const;

interface Shape {
  readonly name: string;
  readonly drawn: ReactNode;
}

/** A head is filled with the face colour, so it is drawn once that is known. */
interface Head {
  readonly name: string;
  readonly drawn: (face: string) => ReactNode;
}

const HEADS: readonly Head[] = [
  { name: "Round", drawn: (face) => <circle cx="32" cy="34" r="22" fill={face} {...outline} /> },
  { name: "Block", drawn: (face) => <rect x="11" y="13" width="42" height="42" rx="8" fill={face} {...outline} /> },
  { name: "Egg", drawn: (face) => <ellipse cx="32" cy="34" rx="19" ry="23" fill={face} {...outline} /> },
  { name: "Bucket", drawn: (face) => <path d="M11 14H53L48 56H16Z" fill={face} {...outline} /> },
  { name: "Gem", drawn: (face) => <path d="M32 11L53 22V46L32 57L11 46V22Z" fill={face} {...outline} /> },
  { name: "Ghost", drawn: (face) => <path d="M12 58V31a20 20 0 0 1 40 0V58l-6.67-5-6.67 5-6.66-5-6.67 5-6.67-5Z" fill={face} {...outline} /> },
];

const EYES: readonly Shape[] = [
  {
    name: "Dots",
    drawn: (
      <>
        <circle cx="24" cy="31" r="3" fill={INK} />
        <circle cx="40" cy="31" r="3" fill={INK} />
      </>
    ),
  },
  {
    name: "Wide",
    drawn: (
      <>
        <circle cx="24" cy="31" r="5" fill={CHALK} stroke={INK} strokeWidth="2" />
        <circle cx="40" cy="31" r="5" fill={CHALK} stroke={INK} strokeWidth="2" />
        <circle cx="25" cy="31.5" r="2.3" fill={INK} />
        <circle cx="41" cy="31.5" r="2.3" fill={INK} />
      </>
    ),
  },
  { name: "Happy", drawn: <path d="M20 32.5q4-6 8 0M36 32.5q4-6 8 0" {...line} /> },
  { name: "Flat", drawn: <path d="M20 31h8M36 31h8" {...line} /> },
  {
    name: "Tall",
    drawn: (
      <>
        <ellipse cx="24" cy="31" rx="2.6" ry="4.5" fill={INK} />
        <ellipse cx="40" cy="31" rx="2.6" ry="4.5" fill={INK} />
      </>
    ),
  },
  {
    name: "Wink",
    drawn: (
      <>
        <circle cx="24" cy="31" r="3" fill={INK} />
        <path d="M36 30l7 2.5-7 2" {...line} />
      </>
    ),
  },
];

const MOUTHS: readonly Shape[] = [
  { name: "Smile", drawn: <path d="M24 44q8 8 16 0" {...line} /> },
  {
    name: "Grin",
    drawn: (
      <>
        <path d="M23 43.5h18a9 8.5 0 0 1-18 0Z" fill={INK} stroke={INK} strokeWidth="2" strokeLinejoin="round" />
        <path d="M26.5 44.5h11v2.2h-11z" fill={CHALK} />
      </>
    ),
  },
  { name: "Flat", drawn: <path d="M25 46.5h14" {...line} /> },
  { name: "Oh", drawn: <ellipse cx="32" cy="46.5" rx="3.6" ry="4.2" fill={INK} /> },
  { name: "Smirk", drawn: <path d="M25 47q9 3 14-5" {...line} /> },
  { name: "Zigzag", drawn: <path d="M23 47.5l4.5-3.5 4.5 3.5 4.5-3.5 4.5 3.5" {...line} /> },
];

const BROWS: readonly Shape[] = [
  { name: "Level", drawn: <path d="M20 22.5h8M36 22.5h8" {...line} /> },
  { name: "Cross", drawn: <path d="M20 20.5l8 3.5M44 20.5l-8 3.5" {...line} /> },
  { name: "Worried", drawn: <path d="M20 24l8-3.5M36 20.5l8 3.5" {...line} /> },
  { name: "Arched", drawn: <path d="M20 24q4-5 8 0M36 24q4-5 8 0" {...line} /> },
];

const NOSES: readonly Shape[] = [
  { name: "Dot", drawn: <circle cx="32" cy="38" r="2" fill={INK} /> },
  { name: "Hook", drawn: <path d="M32 34.5v4.5h3.5" {...line} /> },
  { name: "Wedge", drawn: <path d="M32 35l3.2 5h-6.4Z" fill={INK} stroke={INK} strokeWidth="1.5" strokeLinejoin="round" /> },
  { name: "Scoop", drawn: <path d="M28.8 37.5q3.2 4.5 6.4 0" {...line} /> },
];

interface Colour {
  readonly name: string;
  readonly colour: string;
}

/** Light colours: each carries the ink of the features. */
const FACES: readonly Colour[] = [
  { name: "Yellow", colour: "#ffd21f" },
  { name: "Pink", colour: "#ff5d93" },
  { name: "Green", colour: "#49e08c" },
  { name: "Blue", colour: "#5cb6ff" },
  { name: "Orange", colour: "#ff8a2b" },
  { name: "Chalk", colour: CHALK },
  { name: "Violet", colour: "#b89cff" },
  { name: "Teal", colour: "#2fd6cf" },
];

const BACKGROUNDS: readonly Colour[] = [
  { name: "Board", colour: "#1b1916" },
  { name: "Slate", colour: "#4a463f" },
  { name: "Curtain", colour: "#7a1f2b" },
  { name: "Night", colour: "#1f3a7a" },
  { name: "Baize", colour: "#14523a" },
  { name: "Plum", colour: "#4a2a6b" },
  { name: "Chalk", colour: CHALK },
  { name: "Yellow", colour: "#ffd21f" },
];

/**
 * The parts in the order the editor offers them, each with what it is called and the name of each
 * of its choices. `colours` is set for the two parts that are a colour, with each one's value.
 */
export const AVATAR_PARTS: readonly { readonly part: AvatarPart; readonly label: string; readonly choices: readonly string[]; readonly colours?: readonly string[] }[] = [
  { part: "head", label: "Head", choices: HEADS.map((shape) => shape.name) },
  { part: "eyes", label: "Eyes", choices: EYES.map((shape) => shape.name) },
  { part: "mouth", label: "Mouth", choices: MOUTHS.map((shape) => shape.name) },
  { part: "brows", label: "Brows", choices: BROWS.map((shape) => shape.name) },
  { part: "nose", label: "Nose", choices: NOSES.map((shape) => shape.name) },
  { part: "face", label: "Face colour", choices: FACES.map((colour) => colour.name), colours: FACES.map((colour) => colour.colour) },
  { part: "background", label: "Background colour", choices: BACKGROUNDS.map((colour) => colour.name), colours: BACKGROUNDS.map((colour) => colour.colour) },
];

/** A random Avatar: what the editor's "Random" rolls. `random` gives a number from 0 up to, not including, 1. */
export function randomAvatar(random: () => number = Math.random): Avatar {
  const choices = Object.fromEntries(AVATAR_PARTS.map(({ part, choices }) => [part, Math.floor(random() * choices.length)]));
  return choices as unknown as Avatar;
}

/** Whether two Avatars are the same seven choices. */
export function sameAvatar(a: Avatar, b: Avatar): boolean {
  return AVATAR_PARTS.every(({ part }) => a[part] === b[part]);
}

/**
 * The choice a number names. The server only ever stores a number within its part's range, so the
 * first choice is drawn for anything else, rather than a face with a hole in it.
 */
function chosen<T>(choices: readonly T[], index: number): T {
  return choices[index] ?? choices[0]!;
}

/**
 * Draws an Avatar. `size` is its width and height in pixels; without one it fills the box it is
 * put in, which CSS sizes. With a `label` it is a picture with that name for a screen reader;
 * without one it is decoration beside words that already say whose it is.
 */
export function AvatarDrawn({ avatar, size, label }: { avatar: Avatar; size?: number; label?: string }) {
  const face = chosen(FACES, avatar.face).colour;
  return (
    <svg
      className="site-avatar"
      viewBox="0 0 64 64"
      {...(size === undefined ? {} : { width: size, height: size })}
      {...(label === undefined ? { "aria-hidden": true } : { role: "img", "aria-label": label })}
      data-avatar={AVATAR_PARTS.map(({ part }) => avatar[part]).join("-")}
    >
      <rect width="64" height="64" fill={chosen(BACKGROUNDS, avatar.background).colour} />
      {chosen(HEADS, avatar.head).drawn(face)}
      {chosen(BROWS, avatar.brows).drawn}
      {chosen(EYES, avatar.eyes).drawn}
      {chosen(NOSES, avatar.nose).drawn}
      {chosen(MOUTHS, avatar.mouth).drawn}
    </svg>
  );
}
