// Exercise the real combined editor against persisted settings and decoder state.
import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";

const source = path => readFileSync(new URL(path, import.meta.url), "utf8");
const asModule = text => "data:text/javascript;base64," + Buffer.from(text).toString("base64");
const backend = asModule(source("../frontend/backend.js").replace('import { Call } from "/wails/runtime.js";',
  "const Call = {ByName:(...args)=>globalThis.__voiceEditorCall(...args)};"));
const format = asModule(source("../frontend/voice-format.js"));
const hotwords = asModule(source("../frontend/hotwords-editor.js").replace('"./backend.js"', JSON.stringify(backend)));
const {initVoiceCommands} = await import(asModule(source("../frontend/voice-commands.js")
  .replace('"./backend.js"', JSON.stringify(backend))
  .replace('"./voice-format.js"', JSON.stringify(format))
  .replace('"./hotwords-editor.js"', JSON.stringify(hotwords))));

// Small DOM surface for editable rows, dialog lifetime and safe text rendering.
class Element {
  constructor(tag = "div") {
    this.tagName = tag;
    this.children = [];
    this.value = "";
    this.hidden = false;
    this.disabled = false;
    this.open = false;
    this.attributes = {};
    this.listeners = {};
    this.classes = new Set();
    this.classList = {toggle: (name, enabled) => enabled ? this.classes.add(name) : this.classes.delete(name)};
  }
  get firstElementChild() { return this.children[0]; }
  get textContent() { return (this.text || "") + this.children.map(child => child.textContent).join(" "); }
  set textContent(value) { this.text = String(value); this.children = []; }
  set innerHTML(value) { assert.fail("user text must never be rendered as HTML: " + value); }
  append(...children) { for (const child of children) { child.parent = this; this.children.push(child); } }
  replaceChildren(...children) { this.children = []; this.text = ""; this.append(...children); }
  remove() { this.parent.children = this.parent.children.filter(child => child !== this); }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener(name, fn) { this.listeners[name] = fn; }
  focus() { this.focused = true; }
  scrollIntoView() {}
  showModal() { this.open = true; }
  close() { this.open = false; this.listeners.close?.(); }
}

// Native calls never expose a recognizer restart API to this controller.
async function setup({words = "Università di Bologna\nDIT", boost = 1.5, tokenization = "greedy", active = false, status,
  loadWords, saveWords, getStatus, editorTab, saveEditorTab, biases} = {}) {
  const elements = {};
  globalThis.document = {
    getElementById: id => elements[id] ||= new Element(),
    createElement: tag => new Element(tag)
  };
  const persisted = {commands: [{t: "a capo", r: "\n"}, {t: "barra", r: "\\"}], words: {text: words, boost, tokenization}, editorTab};
  if (biases !== undefined) persisted.words.biases = structuredClone(biases);
  const calls = [];
  const logs = [];
  let pending = false;
  const state = () => ({active, pending, status: status || {mode: active ? "loaded" : "inactive", loaded: 2, tokenization}});
  globalThis.__voiceEditorCall = async (name, value) => {
    const method = name.split(".").slice(-2).join(".");
    calls.push([method, structuredClone(value)]);
    if (method === "VoiceCommandsService.Load") return structuredClone(persisted.commands);
    if (method === "VoiceCommandsService.Save") { persisted.commands = structuredClone(value); return; }
    if (method === "HotWordsService.Load") return loadWords ? loadWords() : structuredClone(persisted.words);
    if (method === "HotWordsService.Status") return getStatus ? getStatus() : state();
    if (method === "HotWordsService.Save") {
      await saveWords?.(value);
      pending = active && JSON.stringify(value) !== JSON.stringify(persisted.words);
      persisted.words = structuredClone(value);
      return state();
    }
    assert.fail("unexpected native operation: " + method);
  };
  const controller = await initVoiceCommands({
    log: (...entry) => logs.push(entry),
    getEditorTab: () => persisted.editorTab,
    saveEditorTab: async tab => {
      if (saveEditorTab) await saveEditorTab(tab);
      persisted.editorTab = tab;
    },
  });
  const open = () => elements.openVoiceCommands.onclick();
  const submit = () => elements.voiceCommandsForm.onsubmit({preventDefault() {}});
  return {controller, elements, persisted, calls, logs, open, submit};
}

// Text inputs implicitly submit the form unless their keyboard handler cancels it.
async function pressEnter(ui, input, options = {}) {
  let prevented = false;
  input.onkeydown?.({key: "Enter", preventDefault() { prevented = true; }, ...options});
  if (!prevented && !options.isComposing && options.keyCode !== 229) await ui.submit();
  return prevented;
}

test("Enter adds only a draft row, skips empty rows and IME, and leaves Save explicit", async () => {
  const ui = await setup({words: ""});
  await ui.open();
  ui.elements.hotWordsTab.onclick();
  ui.elements.addHotWord.onclick();
  const first = ui.elements.hotWordsRows.firstElementChild.firstElementChild;
  first.value = "Forlì";
  assert.equal(await pressEnter(ui, first, {isComposing: true}), false);
  assert.equal(ui.elements.hotWordsRows.children.length, 1);
  assert.equal(await pressEnter(ui, first, {keyCode: 229}), false);
  assert.equal(ui.elements.hotWordsRows.children.length, 1);
  assert.equal(await pressEnter(ui, first), true);
  assert.equal(ui.elements.hotWordsRows.children.length, 2);
  const second = ui.elements.hotWordsRows.children[1].firstElementChild;
  assert.equal(second.focused, true);
  second.value = "   ";
  assert.equal(await pressEnter(ui, second), true);
  assert.equal(await pressEnter(ui, first, {repeat: true}), true);
  assert.equal(ui.elements.hotWordsRows.children.length, 2);
  assert.equal(ui.elements.voiceCommandsDialog.open, true);
  assert.equal(ui.persisted.words.text, "");
  assert.equal(ui.calls.some(([name]) => name.endsWith(".Save")), false);
  second.value = "DIT";
  await ui.submit();
  assert.equal(ui.persisted.words.text, "Forlì\nDIT");
  assert.equal(ui.elements.voiceCommandsDialog.open, false);
});

test("the last tab survives Cancel, Save and a fresh editor without saving drafts", async () => {
  const ui = await setup();
  await ui.open();
  assert.equal(ui.elements.voiceCommandsPanel.hidden, false);
  ui.elements.hotWordsTab.onclick();
  ui.elements.clearHotWords.onclick();
  ui.elements.cancelVoiceCommands.onclick();
  assert.equal(ui.persisted.editorTab, "hotWords");
  assert.equal(ui.calls.some(([name]) => name.endsWith(".Save")), false);
  await ui.open();
  assert.equal(ui.elements.hotWordsPanel.hidden, false);
  assert.equal(ui.elements.voiceCommandsPanel.hidden, true);
  assert.equal(ui.elements.hotWordsRows.children.length, 2);
  ui.elements.cancelVoiceCommands.onclick();
  const restarted = await setup({editorTab: ui.persisted.editorTab});
  await restarted.open();
  assert.equal(restarted.elements.hotWordsTab.attributes["aria-selected"], "true");
  restarted.elements.hotWordsTab.onkeydown({key: "ArrowLeft", preventDefault() {}});
  assert.equal(restarted.persisted.editorTab, "voiceCommands");
  await restarted.submit();
  await restarted.open();
  assert.equal(restarted.elements.voiceCommandsPanel.hidden, false);
  restarted.elements.cancelVoiceCommands.onclick();
});

test("a failed tab preference save does not discard the draft or block reopening", async () => {
  const ui = await setup({saveEditorTab: async () => { throw new Error("Disco non disponibile"); }});
  await ui.open();
  ui.elements.hotWordsTab.onclick();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(ui.elements.hotWordsPanel.hidden, false);
  assert.equal(ui.elements.hotWordsRows.children.length, 2);
  assert.match(ui.logs.at(-1)[0], /memorizzare la scheda/);
  ui.elements.cancelVoiceCommands.onclick();
  await ui.open();
  assert.equal(ui.elements.hotWordsPanel.hidden, false);
  ui.elements.cancelVoiceCommands.onclick();
});

test("Clear all is a draft change, Cancel restores it, and Save disables hotwords only", async () => {
  const ui = await setup({active: true});
  await ui.open();
  ui.elements.hotWordsTab.onclick();
  ui.elements.clearHotWords.onclick();
  assert.equal(ui.elements.hotWordsRows.children.length, 0);
  assert.equal(ui.elements.hotWordsEmpty.hidden, false);
  assert.equal(ui.elements.voiceCommandsRows.children.length, 2);
  assert.equal(ui.calls.some(([name]) => name.endsWith(".Save")), false);
  ui.elements.cancelVoiceCommands.onclick();
  await ui.open();
  assert.equal(ui.elements.hotWordsRows.children.length, 2);
  ui.elements.clearHotWords.onclick();
  await ui.submit();
  assert.equal(ui.persisted.words.text, "");
  assert.deepEqual(ui.persisted.commands, [{t: "a capo", r: "\n"}, {t: "barra", r: "\\"}]);
  assert.equal(ui.elements.voiceCommandsDialog.open, false);
  assert.match(ui.logs.at(-1)[0], /interrompi e riavvia/);
  assert.equal(ui.calls.some(([name]) => /Restart|Reload|Stop|Start/.test(name)), false);
});

test("rows preserve accents and case, serialize one phrase per line, and keep voice escapes", async () => {
  const ui = await setup({words: ""});
  await ui.open();
  ui.elements.addHotWord.onclick();
  ui.elements.hotWordsRows.firstElementChild.firstElementChild.value = "  Gabriele Carioli  ";
  ui.elements.addHotWord.onclick();
  ui.elements.hotWordsRows.children[1].firstElementChild.value = "Università di Bologna";
  ui.elements.addHotWord.onclick();
  ui.elements.hotWordsBoost.value = "2.7";
  ui.elements.hotWordsBoost.oninput();
  assert.equal(ui.elements.hotWordsBoostValue.textContent, "2,7");
  assert.match(ui.elements.hotWordsNotice.textContent, /non salvate/);
  ui.elements.voiceCommandsRows.children[0].children[1].value = "\\n\\n";
  ui.elements.voiceCommandsRows.children[1].children[1].value = "\\\\n";
  await ui.submit();
  assert.deepEqual(ui.persisted.words, {text: "Gabriele Carioli\nUniversità di Bologna", boost: 2.7, tokenization: "greedy"});
  assert.deepEqual(ui.persisted.commands, [{t: "a capo", r: "\n\n"}, {t: "barra", r: "\\n"}]);
});

test("row biases round-trip positive, negative, zero and inherited values with phrase edits", async () => {
  const ui = await setup({words: "Unione Ciechi\nCechi\nDIT\nForli\u0300", tokenization: "dynamic", active: true,
    biases: {DIT: 0, Cechi: -0.5, "Unione Ciechi": 2}});
  await ui.open();
  const rows = ui.elements.hotWordsRows.children;
  assert.deepEqual(rows.map(row => row.children[1].value), ["2", "-0.5", "0", ""]);
  assert.doesNotMatch(ui.elements.hotWordsNotice.textContent, /non salvate/);
  rows[0].firstElementChild.value = "Unione\u0085 Ciechi";
  rows[1].firstElementChild.value = "Cechi errati";
  rows[3].children[1].value = "0.25";
  ui.elements.addHotWord.onclick();
  const lowerCase = rows[4];
  lowerCase.firstElementChild.value = "cechi";
  lowerCase.children[1].value = "-0.25";
  lowerCase.children[1].oninput();
  assert.equal(await pressEnter(ui, lowerCase.children[1]), true);
  assert.equal(rows.length, 6);
  assert.equal(rows[5].firstElementChild.focused, true);
  assert.equal(ui.elements.voiceCommandsDialog.open, true);
  assert.equal(ui.calls.some(([name]) => name.endsWith(".Save")), false);
  await ui.submit();
  assert.deepEqual(ui.persisted.words, {text: "Unione\u0085 Ciechi\nCechi errati\nDIT\nForli\u0300\ncechi", boost: 1.5,
    tokenization: "dynamic", biases: {"Unione Ciechi": 2, "Cechi errati": -0.5, DIT: 0, "Forlì": 0.25, cechi: -0.25}});
  assert.match(ui.logs.at(-1)[0], /interrompi e riavvia/);
  await ui.open();
  assert.deepEqual(ui.elements.hotWordsRows.children.map(row => row.children[1].value), ["2", "-0.5", "0", "0.25", "-0.25"]);
  assert.doesNotMatch(ui.elements.hotWordsNotice.textContent, /non salvate/);
  ui.elements.cancelVoiceCommands.onclick();
});

test("erasing row biases, removing rows and Clear all stay drafts until saved", async () => {
  const original = {"Unione Ciechi": 2, Cechi: -0.5, DIT: 0};
  const ui = await setup({words: "Unione Ciechi\nCechi\nDIT", biases: original});
  await ui.open();
  ui.elements.hotWordsRows.children[0].children[1].value = "";
  ui.elements.hotWordsRows.children[1].children[2].onclick();
  ui.elements.cancelVoiceCommands.onclick();
  assert.deepEqual(ui.persisted.words.biases, original);
  await ui.open();
  assert.deepEqual(ui.elements.hotWordsRows.children.map(row => row.children[1].value), ["2", "-0.5", "0"]);
  ui.elements.clearHotWords.onclick();
  ui.elements.cancelVoiceCommands.onclick();
  assert.deepEqual(ui.persisted.words.biases, original);
  await ui.open();
  ui.elements.hotWordsRows.children[0].children[1].value = "";
  ui.elements.hotWordsRows.children[1].children[2].onclick();
  await ui.submit();
  assert.equal(ui.persisted.words.text, "Unione Ciechi\nDIT");
  assert.deepEqual(ui.persisted.words.biases, {DIT: 0});
  await ui.open();
  ui.elements.clearHotWords.onclick();
  await ui.submit();
  assert.deepEqual(ui.persisted.words, {text: "", boost: 1.5, tokenization: "greedy"});
});

test("invalid or conflicting row biases cannot save either dictionary", async () => {
  const ui = await setup({words: "Forlì"});
  await ui.open();
  const row = ui.elements.hotWordsRows.firstElementChild;
  for (const invalid of ["-5.1", "5.1", "NaN", "Infinity"]) {
    row.children[1].value = invalid;
    assert.doesNotThrow(() => row.children[1].oninput());
    await ui.submit();
    assert.match(ui.elements.voiceCommandsError.textContent, /compreso tra -5 e 5/);
  }
  row.children[1].value = "";
  row.children[1].validity = {badInput: true};
  await ui.submit();
  assert.match(ui.elements.voiceCommandsError.textContent, /compreso tra -5 e 5/);
  row.children[1].validity.badInput = false;
  row.firstElementChild.value = "";
  row.children[1].value = "-0.5";
  await ui.submit();
  assert.match(ui.elements.voiceCommandsError.textContent, /Inserisci una hotword/);
  row.firstElementChild.value = "Forlì";
  row.children[1].value = "";
  ui.elements.addHotWord.onclick();
  const duplicate = ui.elements.hotWordsRows.children[1];
  duplicate.firstElementChild.value = "Forli\u0300";
  duplicate.children[1].value = "1.5";
  await ui.submit();
  assert.match(ui.elements.voiceCommandsError.textContent, /bias diversi/);
  assert.equal(ui.calls.some(([name]) => name.endsWith(".Save")), false);
  assert.equal(ui.elements.voiceCommandsDialog.open, true);
  row.children[1].value = "1.5";
  await ui.submit();
  assert.deepEqual(ui.persisted.words.biases, {"Forlì": 1.5});
});

test("status distinguishes negative scores and disabled voices without implying a load error", async () => {
  const ui = await setup({status: {mode: "loaded", loaded: 2, entries: [
    {phrase: "Unione Ciechi", score: 1.5, sequences: ["▁Unione ▁Ciechi"]},
    {phrase: "Cechi", score: -0.5, sequences: ["▁Cechi"]},
    {phrase: "DIT", score: 0, disabled: true}
  ]}});
  await ui.open();
  const entries = ui.elements.hotWordsStatus.children.find(child => child.tagName === "ul").children;
  assert.match(entries[0].textContent, /Bias: 1,5/);
  assert.match(entries[1].textContent, /Bias: -0,5/);
  assert.match(entries[2].textContent, /Voce disattivata \(bias 0\)/);
  assert.doesNotMatch(ui.elements.hotWordsStatus.textContent, /non sono state caricate/);
  ui.elements.cancelVoiceCommands.onclick();
});

test("a failed hotword save keeps the draft open and permits retry without losing commands", async () => {
  let fail = true;
  const ui = await setup({saveWords: async () => { if (fail) throw new Error("Disco non disponibile"); }});
  await ui.open();
  ui.elements.voiceCommandsRows.children[0].children[1].value = "\\n\\n";
  ui.elements.clearHotWords.onclick();
  await ui.submit();
  assert.equal(ui.elements.voiceCommandsDialog.open, true);
  assert.equal(ui.elements.hotWordsRows.children.length, 0);
  assert.equal(ui.persisted.words.text, "Università di Bologna\nDIT");
  assert.equal(ui.controller.get()[0].r, "\n\n");
  assert.match(ui.elements.voiceCommandsError.textContent, /Comandi vocali salvati.*Hotwords non salvate.*Disco/);
  fail = false;
  await ui.submit();
  assert.equal(ui.persisted.words.text, "");
  assert.equal(ui.elements.voiceCommandsDialog.open, false);
});

test("legacy bias above five becomes a consistent unsaved draft until Save", async () => {
  const ui = await setup({boost: 10, active: true});
  await ui.open();
  assert.equal(ui.elements.hotWordsBoost.value, "5");
  assert.equal(ui.elements.hotWordsBoostValue.textContent, "5");
  assert.match(ui.elements.hotWordsNotice.textContent, /Modifiche non salvate/);
  assert.equal(ui.persisted.words.boost, 10);
  assert.equal(ui.calls.some(([name]) => name.endsWith(".Save")), false);
  ui.elements.cancelVoiceCommands.onclick();
  assert.equal(ui.persisted.words.boost, 10);
  await ui.open();
  await ui.submit();
  assert.equal(ui.persisted.words.boost, 5);
  assert.match(ui.logs.at(-1)[0], /interrompi e riavvia/);
});

test("editing and cancelling a list or bias preserves the selected dynamic tokenizer", async () => {
  const ui = await setup({tokenization: "dynamic", active: true});
  await ui.open();
  ui.elements.clearHotWords.onclick();
  ui.elements.hotWordsBoost.value = "2.5";
  ui.elements.hotWordsBoost.oninput();
  ui.elements.cancelVoiceCommands.onclick();
  assert.deepEqual(ui.persisted.words, {text: "Università di Bologna\nDIT", boost: 1.5, tokenization: "dynamic"});
  assert.equal(ui.calls.some(([name]) => name.endsWith(".Save")), false);
  await ui.open();
  ui.elements.hotWordsRows.firstElementChild.firstElementChild.value = "Gabriele Carioli";
  ui.elements.hotWordsBoost.value = "2.5";
  ui.elements.hotWordsBoost.oninput();
  await ui.submit();
  assert.deepEqual(ui.persisted.words, {text: "Gabriele Carioli\nDIT", boost: 2.5, tokenization: "dynamic"});
  assert.equal(ui.calls.some(([name]) => /Restart|Reload|Stop|Start/.test(name)), false);
});

test("a legacy payload without tokenization uses greedy without changing the report", async () => {
  const ui = await setup({loadWords: async () => ({text: "DIT", boost: 1.5}),
    status: {mode: "loaded", tokenization: "dynamic", entries: [{phrase: "DIT", tokenization: "dynamic", sequences: ["▁DIT"]}]}});
  await ui.open();
  assert.doesNotMatch(ui.elements.hotWordsNotice.textContent, /non salvate/);
  assert.match(ui.elements.hotWordsStatus.textContent, /Tokenizzazione: Metodo precedente/);
  assert.doesNotMatch(ui.elements.hotWordsStatus.textContent, /Ripiego/);
  await ui.submit();
  assert.deepEqual(ui.persisted.words, {text: "DIT", boost: 1.5, tokenization: "greedy"});
});

test("decoder status identifies fallback only on the affected entry, independent of saved settings", async () => {
  const ui = await setup({tokenization: "dynamic", getStatus: async () => ({active: true, pending: true,
    status: {mode: "loaded", tokenization: "greedy", entries: [
      {phrase: "DIT", tokenization: "greedy", sequences: ["▁DIT"]},
      {phrase: "Nome complesso", tokenization: "dynamic-fallback", sequences: ["▁Nome ▁complesso"]}
    ]}})});
  await ui.open();
  const report = ui.elements.hotWordsStatus;
  assert.match(report.textContent, /Tokenizzazione: Longest match/);
  assert.doesNotMatch(report.textContent, /Tokenizzazione: Metodo precedente/);
  assert.match(report.textContent, /lista già caricata.*modifiche salvate sono in attesa/);
  const entries = report.children.find(child => child.tagName === "ul").children;
  assert.doesNotMatch(entries[0].textContent, /Ripiego/);
  assert.match(entries[1].textContent, /Ripiego sul metodo precedente/);
  ui.elements.cancelVoiceCommands.onclick();
});

test("a list load failure cannot silently overwrite saved hotwords", async () => {
  const ui = await setup({loadWords: async () => { throw new Error("Configurazione illeggibile"); }});
  await ui.open();
  assert.equal(ui.elements.saveVoiceCommands.disabled, true);
  assert.match(ui.elements.voiceCommandsError.textContent, /Configurazione illeggibile/);
  await ui.submit();
  assert.equal(ui.calls.some(([name]) => name.endsWith(".Save")), false);
  ui.elements.cancelVoiceCommands.onclick();
});

test("status failure does not block editing and diagnostics treat user text literally", async () => {
  const ui = await setup({getStatus: async () => { throw new Error("Stato <non disponibile>"); }});
  await ui.open();
  assert.equal(ui.elements.saveVoiceCommands.disabled, false);
  assert.match(ui.elements.hotWordsStatus.textContent, /Stato <non disponibile>/);
  ui.elements.cancelVoiceCommands.onclick();
  const report = await setup({status: {model: "Kroko-IT-Community-64-L-Streaming-001.data", mode: "loaded", loaded: 3, vocabularySize: 650,
    entries: [{phrase: "<img src=x onerror=alert(1)>", sequences: ["</code><script>bad()</script>"], error: "<errore>"}]}});
  await report.open();
  const text = report.elements.hotWordsStatus.textContent;
  assert.match(text, /Ultimo avvio: Italiano · Community 64-L/);
  assert.doesNotMatch(text, /Streaming-001\.data/);
  assert.match(text, /Riconoscimento fermo/);
  assert.match(text, /<img src=x onerror=alert\(1\)>/);
  assert.match(text, /<script>bad\(\)<\/script>/);
  report.elements.cancelVoiceCommands.onclick();
});

test("a delayed list load from a cancelled opening cannot replace a newer draft", async () => {
  let resolveFirst;
  let count = 0;
  const ui = await setup({loadWords: () => ++count === 1
    ? new Promise(resolve => { resolveFirst = resolve; })
    : Promise.resolve({text: "Nuova conferenza", boost: 2})});
  const first = ui.open();
  ui.elements.cancelVoiceCommands.onclick();
  await ui.open();
  resolveFirst({text: "Vecchia conferenza", boost: 1.5});
  await first;
  assert.equal(ui.elements.hotWordsRows.firstElementChild.firstElementChild.value, "Nuova conferenza");
  assert.equal(ui.elements.hotWordsBoostValue.textContent, "2");
  assert.equal(ui.elements.saveVoiceCommands.disabled, false);
  ui.elements.cancelVoiceCommands.onclick();
});

test("pending status describes the active list separately from saved changes", async () => {
  const ui = await setup({getStatus: async () => ({active: true, pending: true,
    status: {model: "Kroko-IT-Pro-32-L-Streaming-001.data", mode: "loaded", loaded: 5}})});
  await ui.open();
  assert.match(ui.elements.hotWordsNotice.textContent, /Modifiche salvate: interrompi e riavvia/);
  assert.match(ui.elements.hotWordsStatus.textContent, /lista già caricata.*modifiche salvate sono in attesa/);
  assert.match(ui.elements.hotWordsStatus.textContent, /Modello attivo: Italiano · Pro 32-L · 001/);
  ui.elements.voiceCommandsTab.onkeydown({key: "ArrowRight", preventDefault() {}});
  assert.equal(ui.elements.hotWordsPanel.hidden, false);
  assert.equal(ui.elements.voiceCommandsPanel.hidden, true);
  assert.equal(ui.elements.hotWordsTab.attributes["aria-selected"], "true");
  assert.equal(ui.elements.hotWordsTab.focused, true);
  ui.elements.cancelVoiceCommands.onclick();
});

test("editor element references and accessible tab targets exist in HTML", () => {
  const html = source("../frontend/index.html");
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]));
  for (const file of ["../frontend/voice-commands.js", "../frontend/hotwords-editor.js"]) {
    const used = [...source(file).matchAll(/\$\("([^"]+)"\)/g)].map(match => match[1]);
    assert.deepEqual(used.filter(id => !ids.has(id)), []);
  }
  for (const match of html.matchAll(/aria-controls="([^"]+)"/g)) assert.ok(ids.has(match[1]));
});
