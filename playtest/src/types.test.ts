// The type check's time limit, and how it sits with the two limits around a whole Playtest.
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { PLAYTEST_TIMEOUT_MS } from "./client.js";
import { sdkForm } from "./sdk.js";
import { checkTypes } from "./types.js";

const GAME = `import { defineGame } from "@boilergames/sdk/v1";
export default defineGame<{ taps: number }, { type: "tap" }>({
  about: { title: "Three Taps", players: { min: 1, max: 4 } },
  start: () => ({ state: { taps: 0 } }),
  onAction: (state) => ({ state: { taps: state.taps + 1 }, end: {} }),
  onLeave: (state) => ({ state }),
  screen: () => ({ parts: [{ kind: "text", text: "taps" }] }),
  controller: () => ({ parts: [{ kind: "button", label: "Tap", action: { type: "tap" } }] }),
});
`;

test("a type check that runs out of time is a problem with the Game, not a failure of the check", async () => {
  const folder = await mkdtemp(join(tmpdir(), "playtest-types-"));
  try {
    // 1 ms: no compiler starts and finishes within it, so this is what a Game whose types take too long gets.
    const problems = await checkTypes(GAME, folder, sdkForm(), 1);
    expect(problems).toEqual([{ stage: "types", message: expect.stringMatching(/^The type check didn't finish within .* seconds?: /) as string }]);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("the service's time limit gives up before the site's own: a runner stopped by systemd is heard as the check failing, never as a second verdict", () => {
  const unit = readFileSync(new URL("../../deploy/boilergames-playtest@.service", import.meta.url), "utf8");
  const seconds = Number(/^RuntimeMaxSec=(\d+)$/m.exec(unit)?.[1]);
  expect(seconds).toBeGreaterThan(0);
  expect(PLAYTEST_TIMEOUT_MS).toBeGreaterThan(seconds * 1000);
});
