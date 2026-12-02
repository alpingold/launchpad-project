/**
 * A colour for each Player (SPEC, "Design"). The site gives each Seat one of 16 colours, by the
 * Seat's number alone, and shows it wherever the site itself shows that Player: the Screen's Lobby
 * and result, and the top of that Player's phone. So a Player can find their own name on the Screen
 * by its colour.
 *
 * The number is the server's: 1 to 16, sent with each Seat in the Room message, and no two Seats in
 * a Room share one (protocol, `seat`). Nothing here reads a Seat's id. A Game never sees the number
 * or the colour: it is given each Player's id and name and nothing else (the SDK's `Player`), and
 * inside a Match every colour is its own Look's.
 *
 * The 16 colours themselves are in pages.css (--site-seat-1 to --site-seat-16), with every other
 * colour of the site.
 */

/** The colour of the Seat with this number, as CSS. */
export function seatColour(number: number): string {
  return `var(--site-seat-${number})`;
}
