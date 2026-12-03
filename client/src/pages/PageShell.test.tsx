// The one shell every page of the site sits in: the way back, the page's name, what the page shows, the foot.
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { App } from "../App.js";
import { PageShell } from "./PageShell.js";

const LINKS =
  '<a href="/privacy">Privacy</a><span class="report-problem"><a href="mailto:hello@boilergames.party?subject=A%20problem%20on%20BoilerGames">Report a problem</a><span>hello@boilergames.party</span></span>' +
  '<p class="site-foot-note">BoilerGames is a student project for Launchpad, a club at Purdue. It isn&#x27;t an official Purdue University site.</p>';
const FOOT = `<footer class="site-foot">${LINKS}</footer>`;

test("a page is its content with the privacy page's link, Report a problem, and the line that says it isn't Purdue's at its foot", () => {
  expect(renderToStaticMarkup(<PageShell>Hello</PageShell>)).toBe(`<main class="page">Hello${FOOT}</main>`);
});

test("a page may say the way back and its name, above what it shows", () => {
  expect(
    renderToStaticMarkup(
      <PageShell name="library" back={{ to: "/", label: "BoilerGames" }} title="Library">
        <p>Every Game.</p>
      </PageShell>,
    ),
  ).toBe(`<main class="page library"><p class="page-back"><a href="/">BoilerGames</a></p><h1>Library</h1><p>Every Game.</p>${FOOT}</main>`);
});

test("a page under the site's top bar has the bar first, then its content in one column, narrow when asked", () => {
  const wide = renderToStaticMarkup(
    <PageShell nav name="library" title="The Library">
      <p>Every Game.</p>
    </PageShell>,
  );
  expect(wide).toMatch(/^<main class="page page-site library"><header class="site-nav">.*<\/header><div class="page-main"><h1>The Library<\/h1><p>Every Game.<\/p><\/div><footer/);
  expect(wide).toContain('href="/library"');
  expect(wide.endsWith(`${FOOT}</main>`)).toBe(true);
  expect(renderToStaticMarkup(<PageShell nav width="narrow" title="Sign in" />)).toContain('<div class="page-main page-narrow"><h1>Sign in</h1></div>');
});

test("a Room's page keeps its foot close, and a page with one line to say has none", () => {
  expect(renderToStaticMarkup(<PageShell foot="close">Join</PageShell>)).toBe(`<main class="page">Join<footer class="site-foot site-foot-close">${LINKS}</footer></main>`);
  expect(renderToStaticMarkup(<PageShell foot="none">Joining…</PageShell>)).toBe('<main class="page">Joining…</main>');
});

// The Screen and the phone need a browser to draw anything: the browser test finds their feet.
test("every page of the site is one shell, with its foot inside it", () => {
  for (const path of ["/", "/library", "/library/x", "/my/games", "/my/games/x", "/my/generations/x", "/make", "/make/ai", "/sign-in", "/sign-in/confirm", "/sign-in/name", "/privacy", "/my/genai-key"]) {
    const html = renderToStaticMarkup(<App path={path} />);
    expect(html, path).toMatch(/^<main class="page[ "]/);
    expect(html.endsWith(`${FOOT}</main>`), path).toBe(true);
    expect(html.match(/<main/g), path).toHaveLength(1);
  }
});
