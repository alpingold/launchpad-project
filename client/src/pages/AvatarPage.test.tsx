// The Avatar's editor as it is first drawn: the preview, a row for each part with every choice
// drawn on the Avatar as it is now, and what can be pressed. (Pressing is in e2e/avatar.spec.ts.)
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { AvatarEditor } from "./AvatarPage.js";
import { PrivacyPage } from "./PrivacyPage.js";

const WRENS = { head: 2, eyes: 1, mouth: 0, brows: 3, nose: 1, face: 5, background: 2 };
const ME = { id: "a", email: "wren@purdue.edu", displayName: "Wren Halloway", description: "", avatar: WRENS };
const editor = (start?: typeof WRENS) => renderToStaticMarkup(<AvatarEditor me={ME} {...(start === undefined ? {} : { start })} onSaved={() => undefined} />);

/** One part's row: from its label to the next row's. */
function row(html: string, label: string): string {
  const from = html.indexOf(`role="group" aria-label="${label}"`);
  const to = html.indexOf('role="group"', from + 1);
  return html.slice(from, to === -1 ? undefined : to);
}

test("the editor shows the Avatar as it is now, large and at the sizes it has around the site", () => {
  const html = editor();
  expect(html).toMatch(/<div class="avatar-preview-big"><svg class="site-avatar" viewBox="0 0 64 64" role="img" aria-label="Your Avatar as it is now" data-avatar="2-1-0-3-1-5-2">/);
  for (const size of [96, 40, 24]) expect(html).toContain(`<svg class="site-avatar" viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true" data-avatar="2-1-0-3-1-5-2">`);
  expect(html).toContain("as it appears around the site");
});

test("there is a row for each part, in order, with a button for each of its choices: 6, 6, 6, 4, 4, 8 and 8", () => {
  const html = editor();
  const labels = [...html.matchAll(/role="group" aria-label="([^"]+)"/g)].map((found) => found[1]);
  expect(labels).toEqual(["Head", "Eyes", "Mouth", "Brows", "Nose", "Face colour", "Background colour"]);
  expect(labels.map((label) => (row(html, label!).match(/<button/g) ?? []).length)).toEqual([6, 6, 6, 4, 4, 8, 8]);
  expect([...row(html, "Head").matchAll(/<button[^>]*aria-label="([^"]+)"/g)].map((found) => found[1])).toEqual(["Round", "Block", "Egg", "Bucket", "Gem", "Ghost"]);
  expect([...row(html, "Background colour").matchAll(/<button[^>]*aria-label="([^"]+)"/g)].map((found) => found[1])).toEqual(["Board", "Slate", "Curtain", "Night", "Baize", "Plum", "Chalk", "Yellow"]);
});

test("each shape's choice is drawn on the Avatar as it is now, with only that part changed, and the one chosen is marked", () => {
  const html = editor();
  // The heads: the same eyes, mouth, brows, nose and colours as now, under each of the six heads.
  expect([...row(html, "Head").matchAll(/data-avatar="([^"]+)"/g)].map((found) => found[1])).toEqual(["0-1-0-3-1-5-2", "1-1-0-3-1-5-2", "2-1-0-3-1-5-2", "3-1-0-3-1-5-2", "4-1-0-3-1-5-2", "5-1-0-3-1-5-2"]);
  expect([...row(html, "Nose").matchAll(/data-avatar="([^"]+)"/g)].map((found) => found[1])).toEqual(["2-1-0-3-0-5-2", "2-1-0-3-1-5-2", "2-1-0-3-2-5-2", "2-1-0-3-3-5-2"]);
  // Which is chosen: the third head (Egg), the first mouth (Smile), the sixth face colour (Chalk).
  const pressed = (label: string) => [...row(html, label).matchAll(/aria-pressed="(true|false)"/g)].map((found) => found[1] === "true").indexOf(true);
  expect(["Head", "Eyes", "Mouth", "Brows", "Nose", "Face colour", "Background colour"].map(pressed)).toEqual([2, 1, 0, 3, 1, 5, 2]);
  expect(row(html, "Head").match(/aria-pressed="true"/g)).toHaveLength(1);
});

test("a colour is shown as itself, one of the site's own", () => {
  const html = editor();
  expect([...row(html, "Face colour").matchAll(/style="background:(#[0-9a-f]{6})"/g)].map((found) => found[1])).toEqual(["#ffd21f", "#ff5d93", "#49e08c", "#5cb6ff", "#ff8a2b", "#f3eee2", "#b89cff", "#2fd6cf"]);
});

test("Save can be pressed once the Avatar differs from the saved one; Random always can; there is nothing to upload", () => {
  expect(editor()).toContain('<button class="page-button page-button-big" type="button" disabled="">Save Avatar</button>');
  const changed = editor({ ...WRENS, mouth: 3 });
  expect(changed).toContain('<button class="page-button page-button-big" type="button">Save Avatar</button>');
  expect(changed).toContain('<button class="page-button page-button-quiet" type="button">Random</button>');
  expect(changed).not.toMatch(/<input|type="file"|<form/);
});

test("the privacy page says what an Avatar is: choices the site keeps, public, and nothing uploaded", () => {
  const said = renderToStaticMarkup(<PrivacyPage />)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
  expect(said).toContain("the seven choices your Avatar is made of");
  expect(said).toContain("Your display name and your Avatar are public");
  expect(said).toContain("nothing is uploaded: the site keeps only which ones you chose");
  expect(said).toContain("It shows your display name, your Avatar, the description you wrote for it");
});
