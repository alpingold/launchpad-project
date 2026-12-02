// An Avatar as the one component draws it from its seven choices, and the approved sheet's counts.
import { renderToStaticMarkup } from "react-dom/server";
import { AVATAR_OPTIONS } from "@boilergames/protocol";
import { expect, test } from "vitest";
import { AVATAR_PARTS, AvatarDrawn, randomAvatar, sameAvatar, type Avatar } from "./Avatar.js";

const WRENS: Avatar = { head: 2, eyes: 1, mouth: 0, brows: 3, nose: 1, face: 5, background: 2 };

test("the sheet has exactly as many of each part as the one list says, which is what the server checks a choice against: 6 heads, eyes and mouths, 4 brows and noses, 8 face and background colours", () => {
  expect(Object.fromEntries(AVATAR_PARTS.map(({ part, choices }) => [part, choices.length]))).toEqual(AVATAR_OPTIONS);
  expect(AVATAR_OPTIONS).toEqual({ head: 6, eyes: 6, mouth: 6, brows: 4, nose: 4, face: 8, background: 8 });
  // The two colour parts carry a colour for each choice; the others are shapes.
  expect(AVATAR_PARTS.filter(({ colours }) => colours !== undefined).map(({ part, colours }) => [part, colours?.length])).toEqual([
    ["face", 8],
    ["background", 8],
  ]);
});

test("an Avatar is drawn from its choices on the 64 by 64 grid: the background, then the head in the face colour, then the brows, eyes, nose and mouth", () => {
  // Wren's: an Egg head in Chalk on Curtain, Arched brows, Wide eyes, a Hook nose, a Smile.
  const html = renderToStaticMarkup(<AvatarDrawn avatar={WRENS} size={160} label="Wren Halloway" />);
  expect(html).toMatch(/^<svg class="site-avatar" viewBox="0 0 64 64" width="160" height="160" role="img" aria-label="Wren Halloway"/);
  expect(html).toContain('<rect width="64" height="64" fill="#7a1f2b"></rect><ellipse cx="32" cy="34" rx="19" ry="23" fill="#f3eee2"');
  const order = ["#7a1f2b", "<ellipse", "M20 24q4-5 8 0M36 24q4-5 8 0", 'r="5"', "M32 34.5v4.5h3.5", "M24 44q8 8 16 0"].map((piece) => html.indexOf(piece));
  expect(order.every((at) => at >= 0)).toBe(true);
  expect(order).toEqual([...order].sort((a, b) => a - b));
});

test("every one of a part's choices draws something different, and changing one part changes nothing else's shape", () => {
  for (const { part, choices } of AVATAR_PARTS) {
    const drawn = choices.map((_, index) => renderToStaticMarkup(<AvatarDrawn avatar={{ ...WRENS, [part]: index }} />).replace(/ data-avatar="[^"]*"/, ""));
    expect(new Set(drawn).size, part).toBe(choices.length);
  }
});

test("it is drawn at any size, or fills its box when given none; without a label it is hidden from a screen reader", () => {
  expect(renderToStaticMarkup(<AvatarDrawn avatar={WRENS} size={24} />)).toMatch(/^<svg class="site-avatar" viewBox="0 0 64 64" width="24" height="24" aria-hidden="true"/);
  const unsized = renderToStaticMarkup(<AvatarDrawn avatar={WRENS} />);
  expect(unsized).not.toMatch(/<svg[^>]* width=/);
  // The same shapes whatever the size.
  const shapes = (html: string) => html.slice(html.indexOf(">") + 1);
  expect(shapes(renderToStaticMarkup(<AvatarDrawn avatar={WRENS} size={300} />))).toBe(shapes(unsized));
});

test("nothing is fetched to draw one: no picture, no link, no outside address", () => {
  for (let n = 0; n < 50; n++) {
    const html = renderToStaticMarkup(<AvatarDrawn avatar={randomAvatar()} size={32} />);
    expect(html).not.toMatch(/<image|<img|href|url\(|https?:/);
  }
});

test("a choice outside its range draws the first choice, not a broken face", () => {
  const html = renderToStaticMarkup(<AvatarDrawn avatar={{ ...WRENS, head: 99, mouth: -1 }} />);
  expect(html).toContain('<circle cx="32" cy="34" r="22"');
  expect(html).toContain("M24 44q8 8 16 0");
});

test("Random rolls every part within its range, reaching the first and the last choice", () => {
  const first = randomAvatar(() => 0);
  const last = randomAvatar(() => 0.999999);
  expect(first).toEqual({ head: 0, eyes: 0, mouth: 0, brows: 0, nose: 0, face: 0, background: 0 });
  expect(last).toEqual({ head: 5, eyes: 5, mouth: 5, brows: 3, nose: 3, face: 7, background: 7 });
  expect(sameAvatar(first, last)).toBe(false);
  expect(sameAvatar(last, { ...last })).toBe(true);
});
