import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const asModule = source => "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};
const tick = () => new Promise(resolve => setImmediate(resolve));

async function setup({ snapshot = { final: "Prima riga\nSeconda riga", revision: 4 }, native } = {}) {
  const button = { disabled: false, attributes: {}, setAttribute(key, value) { this.attributes[key] = value; } };
  const events = {}, calls = [], failures = [];
  let visible = false;
  globalThis.__interpreterPreviewMock = {
    Events: { On: (name, fn) => { events[name] = fn; } },
    Call: { ByName: async (name, ...args) => {
      assert.match(name, /^github\.com\/bilo1967\/LS\.DIT\/internal\/desktop\.InterpreterPreviewService\./);
      const method = name.split(".").at(-1);
      calls.push([method, ...args]);
      if (native) return native(method, args);
      if (method === "Toggle") return visible = !visible;
      if (method === "Hide") visible = false;
    } },
  };
  const backend = asModule((await readFile(new URL("../frontend/backend.js", import.meta.url), "utf8"))
    .replace('import { Call } from "/wails/runtime.js";', 'const Call = { ByName: (...args) => globalThis.__interpreterPreviewMock.Call.ByName(...args) };'));
  const source = (await readFile(new URL("../frontend/interpreter-preview-window.js", import.meta.url), "utf8"))
    .replace('import { Events } from "/wails/runtime.js";', 'const Events = { On: (...args) => globalThis.__interpreterPreviewMock.Events.On(...args) };')
    .replace('"./backend.js"', JSON.stringify(backend));
  const { initInterpreterPreview } = await import(asModule(source));
  const controller = initInterpreterPreview({ button, getSnapshot: () => snapshot,
    failure: (...args) => failures.push(args) });
  const visibility = visible => events["lsdit:interpreter-preview:visibility"]({ data: { visible } });
  return { button, calls, failures, controller, visibility };
}

test("opening and reopening load the complete current subtitles before toggling", async () => {
  const snapshot = { final: "Prima riga\nSeconda riga", revision: 4 };
  const ui = await setup({ snapshot });
  await ui.button.onclick();
  assert.deepEqual(ui.calls, [["Update", { text: snapshot.final, revision: 4 }], ["Toggle"]]);
  assert.equal(ui.button.attributes["aria-pressed"], "true");
  assert.equal(ui.button.attributes["aria-label"], "Nascondi sottotitoli interprete");
  await ui.button.onclick();
  assert.equal(ui.button.attributes["aria-pressed"], "false");
  snapshot.final += "\nTerza riga";
  snapshot.revision++;
  await ui.button.onclick();
  assert.deepEqual(ui.calls.slice(-2), [["Update", { text: snapshot.final, revision: 5 }], ["Toggle"]]);
  assert.equal(ui.button.attributes["aria-pressed"], "true");
  assert.equal(ui.button.disabled, false);
});

test("corrections and empty clears reach the reader even when its window is closed", async () => {
  const ui = await setup();
  await ui.controller.update({ final: "Testo da correggere", revision: 8 });
  await ui.controller.update({ final: "Testo corretto\nNuova riga", revision: 9 });
  await ui.controller.update({ final: "", revision: 10 });
  assert.deepEqual(ui.calls, [
    ["Update", { text: "Testo da correggere", revision: 8 }],
    ["Update", { text: "Testo corretto\nNuova riga", revision: 9 }],
    ["Update", { text: "", revision: 10 }],
  ]);
  assert.equal(ui.button.attributes["aria-pressed"], "false");
});

test("the native X wins over an older pending toggle response", async () => {
  const opened = deferred();
  const ui = await setup({ native: method => method === "Toggle" ? opened.promise : undefined });
  const pending = ui.button.onclick();
  await tick();
  ui.visibility(true);
  ui.visibility(false);
  opened.resolve(true);
  await pending;
  assert.equal(ui.button.attributes["aria-pressed"], "false");
  assert.equal(ui.button.title, "Mostra sottotitoli interprete");
});

test("a role change cancels opening while the initial text update is pending", async () => {
  const updated = deferred();
  const ui = await setup({ native: method => method === "Update" ? updated.promise : undefined });
  const pending = ui.button.onclick();
  await tick();
  const hidden = ui.controller.hide();
  updated.resolve();
  await Promise.all([pending, hidden]);
  assert.deepEqual(ui.calls.map(call => call[0]), ["Update", "Hide"]);
  assert.equal(ui.button.attributes["aria-pressed"], "false");
  assert.equal(ui.button.disabled, false);
});

test("a role change hides after an in-flight native toggle and ignores double clicks", async () => {
  const opened = deferred();
  const ui = await setup({ native: method => method === "Toggle" ? opened.promise : undefined });
  const pending = ui.button.onclick();
  await ui.button.onclick();
  await tick();
  const hidden = ui.controller.hide();
  opened.resolve(true);
  await Promise.all([pending, hidden]);
  assert.deepEqual(ui.calls.map(call => call[0]), ["Update", "Toggle", "Hide"]);
  assert.equal(ui.button.attributes["aria-pressed"], "false");
});

test("a bridge error does not leave the toggle disabled or block subsequent actions", async () => {
  let fail = true;
  const ui = await setup({ native: method => {
    if (fail) throw new Error("Bridge unavailable");
    if (method === "Toggle") return true;
  } });
  await ui.button.onclick();
  assert.equal(ui.failures.length, 1);
  assert.equal(ui.button.disabled, false);
  assert.equal(ui.button.attributes["aria-pressed"], "false");
  assert.deepEqual(ui.calls.map(call => call[0]), ["Update"]);
  fail = false;
  await ui.button.onclick();
  assert.equal(ui.button.attributes["aria-pressed"], "true");
  await ui.controller.hide();
  assert.equal(ui.button.attributes["aria-pressed"], "false");
});
