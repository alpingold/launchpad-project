/**
 * An Avatar's parts, and how many choices each has: the one list. The server checks a choice
 * against it on the way in (server/src/avatars.ts) and the client's shapes are held to it
 * (client/src/avatar/Avatar.tsx, by its test). Not a room message; it is here because this is the
 * package both sides already share.
 */

/** How many choices each part of an Avatar has. A choice is a whole number from 0 up to one less. */
export const AVATAR_OPTIONS = { head: 6, eyes: 6, mouth: 6, brows: 4, nose: 4, face: 8, background: 8 } as const;

/** One Avatar: for each part, which of its choices. `face` and `background` are colours. */
export type Avatar = { readonly [Part in keyof typeof AVATAR_OPTIONS]: number };
