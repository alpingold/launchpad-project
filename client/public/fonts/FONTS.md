# The site's typefaces

Nine: six a Game's Look can name, and three for the site's own pages. Each is served from the
site's own origin, and a browser fetches a font only when text uses it.

## A Look's six

One per Look font name; a page downloads only the one its Game's Look uses. Copied from the Fontsource
packages on npm, which repackage the Google Fonts releases with their licence; no package is a
dependency. Latin subset, woff2.

| Look font   | Typeface              | Files                                                    | Source (npm, exact version)          | Licence     |
| ----------- | --------------------- | -------------------------------------------------------- | ------------------------------------ | ----------- |
| plain       | Atkinson Hyperlegible | atkinson-hyperlegible-400.woff2, -700.woff2               | @fontsource/atkinson-hyperlegible 5.3.0 | SIL OFL 1.1, LICENSE-atkinson-hyperlegible.txt |
| rounded     | Nunito                | nunito-400.woff2, -700.woff2                              | @fontsource/nunito 5.3.0              | SIL OFL 1.1, LICENSE-nunito.txt |
| serif       | Source Serif 4        | source-serif-4-400.woff2, -700.woff2                      | @fontsource/source-serif-4 5.3.1      | SIL OFL 1.1, LICENSE-source-serif-4.txt |
| mono        | JetBrains Mono        | jetbrains-mono-400.woff2, -700.woff2                      | @fontsource/jetbrains-mono 5.3.0      | SIL OFL 1.1, LICENSE-jetbrains-mono.txt |
| poster      | Anton                 | anton-400.woff2 (one weight)                              | @fontsource/anton 5.3.0               | SIL OFL 1.1, LICENSE-anton.txt |
| handwritten | Patrick Hand          | patrick-hand-400.woff2 (one weight)                       | @fontsource/patrick-hand 5.3.0        | SIL OFL 1.1, LICENSE-patrick-hand.txt |

Each file came from `https://cdn.jsdelivr.net/npm/@fontsource/<name>@<version>/files/<name>-latin-<weight>-normal.woff2`
and each licence from `https://cdn.jsdelivr.net/npm/@fontsource/<name>@<version>/LICENSE`, on 2026-11-17.

## The site's own three

For the site's own pages (client/src/pages/fonts.css): home, the Lobby, the Library, a Profile and
the rest, and what the site draws around a Match. Never for a Game's Stage or Controller, which use
the Look's typeface. Got the same way, from the same place, on 2026-12-02; Latin subset, woff2, and
only the weights the pages use.

| Used for                  | Typeface              | Files                                              | Source (npm, exact version)             | Licence     |
| ------------------------- | --------------------- | -------------------------------------------------- | --------------------------------------- | ----------- |
| headings and big labels   | Big Shoulders Display | big-shoulders-display-800.woff2, -900.woff2         | @fontsource/big-shoulders-display 5.3.0 | SIL OFL 1.1, LICENSE-big-shoulders-display.txt |
| text                      | Instrument Sans       | instrument-sans-400.woff2, -500.woff2, -600.woff2   | @fontsource/instrument-sans 5.3.0       | SIL OFL 1.1, LICENSE-instrument-sans.txt |
| a Player's name, only     | Permanent Marker      | permanent-marker-400.woff2 (one weight)             | @fontsource/permanent-marker 5.3.0      | Apache 2.0, LICENSE-permanent-marker.txt |

These three have no resized fallback faces: until one arrives, text shows in a font the device has
(the lists in client/src/pages/pages.css), which is a different width, so text can reflow once when
the font swaps in.

## Fallbacks

For a Look's six.


Until a font arrives, text shows in a system font resized to match it (client/src/kit/fonts.css), so
nothing moves much when the font swaps in. Each typeface has two fallback faces, and a device uses
the first whose system font it has:

| Fallback face  | System fonts it tries, in order                                  | Who has them                                   |
| -------------- | ---------------------------------------------------------------- | ---------------------------------------------- |
| Roboto         | Roboto                                                           | Android                                        |
| Arial          | Arial, Liberation Sans, Arimo, Helvetica                         | Windows, macOS, iOS; Linux (Liberation, Arimo) |
| Noto Serif     | Noto Serif                                                       | Android                                        |
| Times          | Times New Roman, Liberation Serif, Tinos                         | Windows, macOS, iOS; Linux (Liberation, Tinos) |
| Droid Sans Mono | Droid Sans Mono                                                  | Android                                        |
| Courier        | Courier New, Liberation Mono, Cousine                            | Windows, macOS, iOS; Linux (Liberation, Cousine) |

Source Serif 4 uses Noto Serif and Times, JetBrains Mono uses Droid Sans Mono and Courier, and the
four others use Roboto and Arial. Liberation Sans, Serif and Mono, and Arimo, Tinos and Cousine, are
made to have exactly the widths of Arial, Times New Roman and Courier New.

Which numbers were measured, and which are estimates. Measured means: in Chromium, on 2026-11-17,
the width of a sample sentence in the real font against the system font, and the real font's
ascent and descent.

- **Measured:** the Arial, Times and Courier faces, against Liberation Sans, Liberation Serif and
  Liberation Mono on Linux. They hold for Arial, Times New Roman and Courier New because those have
  the same widths. The Arial and Courier numbers were measured with the fonts themselves, the Times
  numbers through a `local()` face; the two ways differ by under half a percent.
- **Measured, against a copy:** the Roboto and Noto Serif faces, against Roboto and Noto Serif from
  Fontsource (`@fontsource/roboto` and `@fontsource/noto-serif` 5.3.0, used only for measuring and not
  kept). A phone's own copy may be a newer version, with slightly different widths.
- **Estimates:**
  - Helvetica, in the Arial face: it was given Arial's numbers, because Arial was drawn to Helvetica's
    widths. It matters only on an Apple device without Arial, and Apple devices ship Arial.
  - The Droid Sans Mono face: it was given the Courier numbers, because every character in Droid Sans
    Mono, JetBrains Mono and Courier New is 0.6 of the font size wide. No copy of Droid Sans Mono was
    at hand to measure.
  - That the names match at all on a real phone: a browser finds a system font by its full or
    PostScript name, and each face lists the names these fonts are known by. That was not checked on a
    real Android phone or iPhone.

The browser test that checks a swap doesn't move a button (e2e/site.spec.ts) runs on Linux, so it
exercises only the Arial face.
