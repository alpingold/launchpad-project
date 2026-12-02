/**
 * Avatars: an account's face on the site, kept as seven choices and never as a picture. What the
 * choices are and how many of each there are is the protocol package's AVATAR_OPTIONS, the one
 * list the client shares; the pages draw them from the site's own shapes
 * (client/src/avatar/Avatar.tsx, which has exactly this many of each).
 *
 * Why choices and not an upload: a picture would have to be stored, resized and reviewed, and an
 * unreviewed site with uploaded pictures is a moderation job. Seven small numbers can only ever
 * draw one of the site's own 221,184 faces.
 *
 * POST /api/me/avatar (profiles.ts) is the only way in, and it checks every choice against its
 * range here. The database keeps the seven numbers as one text (avatarText) and checks nothing.
 */
import { randomInt } from "node:crypto";
import { AVATAR_OPTIONS, type Avatar } from "@boilergames/protocol";
import { z } from "zod";

export { AVATAR_OPTIONS, type Avatar };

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
