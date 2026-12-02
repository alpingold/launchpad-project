// What deploy/Caddyfile promises about response headers. Caddy itself isn't run here, so this reads
// the file: the site's block must send the HTTPS-only header, and the game domain's block must set
// no header at all (the frame page's own headers are the wall, ADR 0004).
import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";

/** The lines inside each `name { ... }` block of the Caddyfile, without comments. */
async function blocks(): Promise<Map<string, string[]>> {
  const text = await readFile(new URL("../../deploy/Caddyfile", import.meta.url), "utf8");
  const found = new Map<string, string[]>();
  let lines: string[] | undefined;
  for (const raw of text.split("\n")) {
    const line = raw.replace(/#.*/, "").trim();
    if (line === "") continue;
    if (lines === undefined) {
      const name = /^(\S+) \{$/.exec(line)?.[1];
      if (name === undefined) throw new Error(`not the start of a block: ${line}`);
      lines = [];
      found.set(name, lines);
    } else if (line === "}") lines = undefined;
    else lines.push(line);
  }
  return found;
}

test("the site tells browsers to come back over HTTPS only, for a year", async () => {
  expect((await blocks()).get("boilergames.party")).toContain('header Strict-Transport-Security "max-age=31536000"');
});

test("the game domain's block only passes requests on: it adds, drops and changes no header", async () => {
  expect((await blocks()).get("boilergames-play.party")).toEqual(["reverse_proxy 127.0.0.1:3001"]);
});
