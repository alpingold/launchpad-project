// A page's notice: the line that tells the visitor something went wrong, or that something waits.
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { Notice } from "./Notice.js";

test("a notice is one line with the class the pages' styles and the browser tests look for", () => {
  expect(renderToStaticMarkup(<Notice>Reconnecting…</Notice>)).toBe('<p class="page-notice">Reconnecting…</p>');
});

test("a notice says how urgent it is, when the page says so", () => {
  expect(renderToStaticMarkup(<Notice role="alert">That file is too large.</Notice>)).toBe('<p class="page-notice" role="alert">That file is too large.</p>');
  expect(renderToStaticMarkup(<Notice role="status">Saved.</Notice>)).toBe('<p class="page-notice" role="status">Saved.</p>');
});

test("with nothing to say, nothing is drawn", () => {
  expect(renderToStaticMarkup(<Notice role="alert">{null}</Notice>)).toBe("");
});

test("a notice may hold a link", () => {
  expect(
    renderToStaticMarkup(
      <Notice role="status">
        <a href="/my/genai-key">save your key</a> first.
      </Notice>,
    ),
  ).toBe('<p class="page-notice" role="status"><a href="/my/genai-key">save your key</a> first.</p>');
});
