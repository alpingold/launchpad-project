/**
 * A colour for each Player (SPEC, "Design"). The site gives each Seat one of 16 colours, by the
 * Seat's number alone, and shows it wherever the site itself shows that Player: the Screen's Lobby
 * and result, and the top of that Player's phone. So a Player can find their own name on the Screen
 * by its colour.
 *
 * Nothing is stored and nothing is sent: both pages work the colour out from the Seat's id, which
 * they already have, so they always agree. A Game never sees it. A Game is given each Player's id
 * and name and nothing else (the SDK's `Player`), and inside a Match every colour is its own Look's.
 *
 * The 16 colours themselves are in pages.css (--site-seat-1 to --site-seat-16), with every other
 * colour of the site.
 */
export const SEAT_COLOURS = 16;

/**
 * A Seat's number: the server names a Room's Seats s1, s2, s3... in the order Players join, and a
 * number is never given out twice in one Room. Should an id ever have no number, its letters are
 * added up instead, so the Seat still gets one number, the same on every page.
 */
export function seatNumber(seatId: string): number {
  const digits = /(\d+)$/.exec(seatId)?.[1];
  if (digits !== undefined && Number(digits) >= 1) return Number(digits);
  let sum = 0;
  for (const letter of seatId) sum += letter.codePointAt(0) ?? 0;
  return (sum % SEAT_COLOURS) + 1;
}

/** The Seat's colour, as CSS. After the 16th Seat a Room gives out, the colours start again. */
export function seatColour(seatId: string): string {
  return `var(--site-seat-${((seatNumber(seatId) - 1) % SEAT_COLOURS) + 1})`;
}
