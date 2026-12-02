/**
 * Avatars: an account's face on the site, kept as seven choices and never as a picture. This file
 * says what the choices are and how many of each there are; the pages draw them from the site's
 * own shapes (client/src/avatar/shapes.tsx, which has exactly this many of each).
 *
 * Why choices and not an upload: a picture would have to be stored, resized and reviewed, and an
 * unreviewed site with uploaded pictures is a moderation job. Seven small numbers can only ever
 * draw one of the site's own 221,184 faces.
 *
 * POST /api/me/avatar (profiles.ts) is the only way in, and it checks every choice against its
 * range here; the database's CHECKs (migrations/0011-avatars.sql) repeat the ranges.
 */
import { randomInt } from "node:crypto";
import { z } from "zod";

/** How many choices each part of an Avatar has. A choice is a whole number from 0 up to one less. */
export const AVATAR_OPTIONS = { head: 6, eyes: 6, mouth: 6, brows: 4, nose: 4, face: 8, background: 8 } as const;

/** One Avatar: for each part, which of its choices. `face` and `background` are colours. */
export type Avatar = { readonly [Part in keyof typeof AVATAR_OPTIONS]: number };

const choice = (options: number) =>
  z
    .number()
    .int()
    .min(0)
    .max(options - 1);

/**
 * An Avatar as a request sends it. Strict: a part left out, a number out of range and a key that
 * isn't one of the seven are all refused, so nothing but the choices is ever stored.
 */
export const avatarSchema: z.ZodType<Avatar> = z.strictObject({
  head: choice(AVATAR_OPTIONS.head),
  eyes: choice(AVATAR_OPTIONS.eyes),
  mouth: choice(AVATAR_OPTIONS.mouth),
  brows: choice(AVATAR_OPTIONS.brows),
  nose: choice(AVATAR_OPTIONS.nose),
  face: choice(AVATAR_OPTIONS.face),
  background: choice(AVATAR_OPTIONS.background),
});

const PARTS = Object.keys(AVATAR_OPTIONS) as (keyof Avatar)[];

/** An Avatar as the database keeps it: its seven numbers in AVATAR_OPTIONS' order, joined by "-", such as "2-1-0-3-1-5-2". */
export function avatarText(avatar: Avatar): string {
  return PARTS.map((part) => avatar[part]).join("-");
}

/** The Avatar that text holds. Only the server writes it (avatarText), from choices it checked. */
export function avatarFromText(text: string): Avatar {
  const numbers = text.split("-").map(Number);
  return Object.fromEntries(PARTS.map((part, index) => [part, numbers[index] ?? 0])) as Avatar;
}

/** A random Avatar: what a new account starts with, so no page has a blank one. */
export function randomAvatar(): Avatar {
  return {
    head: randomInt(AVATAR_OPTIONS.head),
    eyes: randomInt(AVATAR_OPTIONS.eyes),
    mouth: randomInt(AVATAR_OPTIONS.mouth),
    brows: randomInt(AVATAR_OPTIONS.brows),
    nose: randomInt(AVATAR_OPTIONS.nose),
    face: randomInt(AVATAR_OPTIONS.face),
    background: randomInt(AVATAR_OPTIONS.background),
  };
}
