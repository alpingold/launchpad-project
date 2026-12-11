// Saves every slide of the architecture tour (docs/architecture-tour.html, each element with a
// data-slide) as a 1920 x 1080 PNG in docs/tour/slides/, for a presentation.
//
//   node scripts/tour-slides.mjs
//
// It uses the Chromium that the browser tests already installed (@playwright/test), so it needs
// nothing new. A slide is laid out at 1600 x 900 CSS pixels and saved at 1.2 pixels per CSS pixel.
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const tour = join(root, "docs", "architecture-tour.html");
const out = join(root, "docs", "tour", "slides");
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1700, height: 1000 }, deviceScaleFactor: 1.2 });
  await page.goto(pathToFileURL(tour).href);
  // Every slide at exactly 1600 CSS pixels wide, with no border, whatever the page's column is.
  await page.addStyleTag({ content: ".slide { width: 1600px !important; max-width: none !important; border: 0 !important; }" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => [...document.images].every((image) => image.complete));
  const names = await page.$$eval("[data-slide]", (slides) => slides.map((slide) => slide.dataset.slide));
  for (const name of names) {
    // Clipped to exactly 1600 x 900 from the slide's corner, so a slide that sits half a pixel off
    // still saves as 1920 x 1080.
    const slide = page.locator(`[data-slide="${name}"]`);
    await slide.scrollIntoViewIfNeeded();
    const box = await slide.boundingBox();
    if (box === null) throw new Error(`slide ${name} is not shown`);
    await page.screenshot({ path: join(out, `${name}.png`), clip: { x: Math.round(box.x), y: Math.round(box.y), width: 1600, height: 900 } });
    console.log(`docs/tour/slides/${name}.png`);
  }
} finally {
  await browser.close();
}
