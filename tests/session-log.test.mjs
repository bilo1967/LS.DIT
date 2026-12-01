// Exercise panel state and native write ordering without a browser or disk.
import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";
const asModule = source => "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const backend = asModule(readFileSync(new URL("../frontend/backend.js", import.meta.url), "utf8")
  .replace('import { Call } from "/wails/runtime.js";',
    'const Call = {ByName:(...args)=>globalThis.__logNativeCall(...args)};'));
const {initSessionLog} = await import(asModule(readFileSync(new URL("../frontend/session-log.js", import.meta.url), "utf8")
  .replace('"./backend.js"', JSON.stringify(backend))));
const prefix = "github.com/bilo1967/LS.DIT/internal/desktop.LogService.";
const tick = () => new Promise(resolve => setImmediate(resolve));

class Element {
  children = [];
  className = "";
  textContent = "";
  parent = null;
  get isConnected() { return this.parent !== null; }
  append(...items) { for (const item of items) { item.parent = this; this.children.push(item); } }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(item => item !== this); this.parent = null; }
  replaceChildren() { for (const item of this.children) item.parent = null; this.children = []; }
  querySelectorAll(selector) {
    return this.children.flatMap(item => [
      ...(item.className.split(" ").includes(selector.slice(1)) ? [item] : []),
      ...item.querySelectorAll(selector)
    ]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0]; }
}

function setup(call = async () => {}) {
  globalThis.document = {createElement:() => new Element()};
  globalThis.__logNativeCall = call;
  const element = new Element();
  const logger = initSessionLog({element, getRole:() => "interpreter"});
  return {element, logger};
}

test("one provisional row updates without duplicate writes and is removed on final", async () => {
  const calls = [];
  const {element, logger} = setup(async (...args) => calls.push(args));
  logger.interim("prima");
  logger.interim("prima");
  logger.interim("prima parola");
  assert.equal(element.children.length, 1);
  assert.match(logger.text(), /Parziale: prima parola/);
  await tick();
  assert.equal(calls.length, 2);
  logger.log("Prima parola", "", "transcript");
  logger.interim("");
  assert.equal(element.children.length, 1);
  assert.match(logger.text(), /Prima parola/);
  assert.doesNotMatch(logger.text(), /Parziale:/);
  await tick();
});

test("copy keeps hidden technical details and clear resets the provisional row", async () => {
  const {element, logger} = setup();
  logger.log("SDP diagnostico", "dettaglio tecnico", "diagnostic");
  logger.log("Testo finale", "", "transcript");
  assert.match(element.children[0].className, /diagnostic/);
  assert.doesNotMatch(element.children[1].className, /diagnostic/);
  assert.match(logger.text(), /SDP diagnostico\n    dettaglio tecnico/);
  logger.interim("parziale");
  logger.clear();
  assert.equal(logger.text(), "");
  logger.interim("nuovo parziale");
  assert.equal(element.children.length, 1);
  assert.match(logger.text(), /nuovo parziale/);
  await tick();
});

test("session rotations cannot overtake queued log entries", async () => {
  const calls = [];
  let release;
  const {logger} = setup((...args) => {
    calls.push(args);
    if (calls.length === 1) return new Promise(resolve => { release = resolve; });
    return Promise.resolve();
  });
  logger.persist("StartSession", "interpreter");
  logger.log("Prima", "", "transcript");
  logger.persist("StartSession", "room");
  logger.log("Seconda", "", "transcript");
  await tick();
  assert.deepEqual(calls, [[prefix + "StartSession", "interpreter"]]);
  release();
  await tick();
  assert.deepEqual(calls, [
    [prefix + "StartSession", "interpreter"],
    [prefix + "AppendLog", "Prima", "", "transcript"],
    [prefix + "StartSession", "room"],
    [prefix + "AppendLog", "Seconda", "", "transcript"]
  ]);
});

test("a failed disk write does not discard later log entries", async () => {
  const calls = [];
  const warn = console.warn;
  console.warn = () => {};
  try {
    const {logger} = setup(async (...args) => {
      calls.push(args);
      if (calls.length === 1) throw new Error("disk unavailable");
    });
    logger.log("Prima", "", "transcript");
    logger.log("Seconda", "", "transcript");
    await tick();
    assert.equal(calls.length, 2);
    assert.equal(calls[1][1], "Seconda");
  } finally { console.warn = warn; }
});
