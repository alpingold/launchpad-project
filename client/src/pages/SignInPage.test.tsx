// The sign-in page says what an account is for: making Games and Voting. Playing needs none.
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { SignInPage } from "./SignInPage.js";

test("the sign-in page says an account is for making Games and for Voting, and that playing needs none", () => {
  const said = renderToStaticMarkup(<SignInPage />).replace(/<[^>]+>/g, " ");
  expect(said).toContain("You only need this to make Games and to Vote: playing needs no account.");
});
