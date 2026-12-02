// The browser tests: `npm run test:e2e` at the root. Which tests run in which browser and profile
// is decided here, in `projects`.
import { defineConfig, devices } from "@playwright/test";
import type { Profile } from "./fixtures.js";

/**
 * Plain form pages: the site's own pages, with no Game frame on them. What they check is the
 * server's answers and the client's code, which don't differ between browsers, so they run in
 * Chromium only.
 */
const CHROMIUM_ONLY = ["avatar", "creator", "generation", "home", "key", "library", "make", "privacy"].map((name) => `**/${name}.spec.ts`);

/**
 * What a saved profile can change: the walls around a Game, the Game frame (its page comes from the
 * browser's cache), and accounts (a session that outlives a restart). Everything else runs in the
 * fresh profiles only.
 */
const SAVED_PROFILE = ["walls", "frame", "accounts"].map((name) => `**/${name}.spec.ts`);

export default defineConfig<{ profile: Profile }>({
  testDir: ".",
  testMatch: "*.spec.ts",
  globalSetup: "./global-setup.ts",
  outputDir: "test-results",
  // One at a time: the servers and their request counts are shared.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env["CI"],
  // On GitHub, each failure is also written as an annotation on the run, which can be read without
  // downloading the log.
  reporter: process.env["GITHUB_ACTIONS"] ? [["list"], ["github"]] : [["list"]],
  timeout: 60_000,
  // A failed test keeps its trace (every step, console message and network request) and a
  // screenshot, in e2e/test-results/, which CI uploads when a run fails.
  use: { trace: "retain-on-failure", screenshot: "only-on-failure" },
  // Each browser twice: a fresh profile, and a saved one, as a real visitor's browser is (see
  // fixtures.ts). The wall attacks (walls.spec.ts) run in all six: browsers differ in exactly what
  // they let a frame reach. The rest run only where they could come out differently, which halves
  // the runs.
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", testIgnore: CHROMIUM_ONLY, use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", testIgnore: CHROMIUM_ONLY, use: { ...devices["Desktop Safari"] } },
    { name: "chromium-saved", testMatch: SAVED_PROFILE, use: { ...devices["Desktop Chrome"], profile: "saved" } },
    { name: "firefox-saved", testMatch: SAVED_PROFILE, use: { ...devices["Desktop Firefox"], profile: "saved" } },
    { name: "webkit-saved", testMatch: SAVED_PROFILE, use: { ...devices["Desktop Safari"], profile: "saved" } },
  ],
});
