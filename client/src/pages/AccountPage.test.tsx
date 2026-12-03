// The Account page: the order of what is edited there, and what "Delete my account"'s confirm step says before anything is deleted.
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { DeleteAccountStep, ProfileEditor } from "./AccountPage.js";

const ME = { id: "a", email: "ada@purdue.edu", displayName: "Ada", description: "", avatar: { head: 2, eyes: 1, mouth: 0, brows: 3, nose: 1, face: 5, background: 2 } };
const step = (games: number | undefined) => renderToStaticMarkup(<DeleteAccountStep me={ME} games={games} onKeep={() => undefined} onDeleted={() => undefined} />);

test("before the confirmation, the step says the Games go too and that the backups keep the data up to 60 days", () => {
  const html = step(3);
  expect(html).toContain("your account, your display name and your Profile");
  expect(html).toContain("your 3 Games, every Version of them and their code. They leave the Library straight away");
  expect(html).toContain("the Votes you gave, and the Votes your Games were given");
  expect(html).toContain("The nightly backups still hold a copy for up to 60 days");
  expect(html).toContain("can&#x27;t be undone");
  // Both come before the box the address is typed into.
  expect(html.indexOf("60 days")).toBeLessThan(html.indexOf("<input"));
  expect(html.indexOf("your 3 Games")).toBeLessThan(html.indexOf("<input"));
});

test("it counts the Games in words that fit: one, none, or not known yet", () => {
  expect(step(1)).toContain("your 1 Game, every Version");
  expect(step(0)).toContain("any Games you make, every Version");
  expect(step(undefined)).toContain("your Games, every Version");
});

test("the delete button can't be pressed until the account's email address is typed; keeping the account always can", () => {
  const html = step(3);
  expect(html).toContain('<button class="page-button" type="button">Keep my account</button>');
  expect(html).toContain('<button class="page-button page-button-quiet" type="submit" disabled="">Delete my account and everything in it</button>');
});

test("the Account page has the display name and the Profile description together, each with its own Save, then the Profile card", () => {
  const html = renderToStaticMarkup(<ProfileEditor me={ME} lengths={undefined} onSaved={() => undefined} />);
  const at = (words: string) => {
    expect(html).toContain(words);
    return html.indexOf(words);
  };
  expect(at("Display name")).toBeLessThan(at("Save name"));
  expect(at("Save name")).toBeLessThan(at("Profile description"));
  expect(at("Profile description")).toBeLessThan(at("Save description"));
  expect(at("Save description")).toBeLessThan(at("Your Profile"));
});
