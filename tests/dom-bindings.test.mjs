// Guard against JavaScript bootstrap failures caused by renamed HTML element IDs.
import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";

test("main app element references exist in HTML or are created before use", () => {
  const html = readFileSync(new URL("../frontend/index.html", import.meta.url), "utf8");
  const source = readFileSync(new URL("../frontend/app.js", import.meta.url), "utf8");
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]));
  const dynamicallyCreated = [...source.matchAll(/\.id\s*=\s*"([^"]+)"/g)].map(match=>match[1]);
  for (const id of dynamicallyCreated) ids.add(id);
  const used = [...source.matchAll(/\$\("([^"]+)"\)/g)].map(match => match[1]);
  const missing = [...new Set(used.filter(id => !ids.has(id)))];
  assert.deepEqual(missing, [], "unknown DOM IDs can abort the entire JavaScript module at startup");
  assert.match(source, /button:\s*\$\("speechTestToggle"\)/);
});
