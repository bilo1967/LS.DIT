import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

let moduleInstance = 0;
const asModule = source => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');

// Exercise the page module with the native bridge and layout scheduling replaced.
async function setup({ snapshot = { text: '', revision: 0 } } = {}) {
  const elements = Object.fromEntries([
    'previewViewport', 'previewText', 'previewPlaceholder', 'previewNotice', 'previewNoticeText', 'previewResumeHint', 'previewFontDecrease', 'previewFontIncrease',
  ].map(id => [id, {
    textContent: '', hidden: false, disabled: false, scrollTop: 0, scrollHeight: 400,
    style: { properties: {}, setProperty(name, value) { this.properties[name] = value; } },
    set innerHTML(_) { throw new Error('Subtitle text must never be parsed as HTML'); },
  }]));
  const events = {}, calls = [], order = [], frames = [], observers = [];
  globalThis.document = { getElementById: id => elements[id] };
  globalThis.requestAnimationFrame = callback => frames.push(callback);
  globalThis.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.target = target; }
  };
  globalThis.__interpreterPreviewMock = {
    Events: { On(name, callback) { events[name] = callback; order.push('listen'); } },
    callService: async (...args) => { calls.push(args); order.push('snapshot'); return snapshot; },
  };
  const source = (await readFile(new URL('../frontend/interpreter-preview.js', import.meta.url), 'utf8'))
    .replace('import { Events } from "/wails/runtime.js";', 'const Events = globalThis.__interpreterPreviewMock.Events;')
    .replace('import { callService } from "./backend.js";', 'const callService = globalThis.__interpreterPreviewMock.callService;');
  await import(asModule(source + `\n// renderer instance ${++moduleInstance}`));
  const flushFrames = () => { while (frames.length) frames.shift()(); };
  flushFrames();
  return {
    elements, calls, order, observers, frames, flushFrames,
    deliver: data => events['lsdit:interpreter-preview:text']({ data }),
    font: () => elements.previewViewport.style.properties['--subtitle-size'],
  };
}

test('opening the preview loads the latest cumulative text and preserves plain text and newlines', async () => {
  const text = 'Prima riga\n<img src=x onerror="alert(1)">\n  Nome e sigla';
  const ui = await setup({ snapshot: { text, revision: 4 } });
  assert.deepEqual(ui.calls, [['InterpreterPreviewService', 'Snapshot']]);
  assert.deepEqual(ui.order, ['listen', 'snapshot']);
  assert.equal(ui.elements.previewText.textContent, text);
  assert.equal(ui.elements.previewPlaceholder.hidden, true);
  assert.equal(ui.elements.previewViewport.scrollTop, 400);
});

test('a late initial Snapshot cannot overwrite a newer event', async () => {
  let resolveSnapshot;
  const ui = await setup({ snapshot: new Promise(resolve => { resolveSnapshot = resolve; }) });
  ui.deliver({ text: 'Sottotitoli aggiornati', revision: 12 });
  resolveSnapshot({ text: 'Sottotitoli precedenti', revision: 11 });
  await new Promise(resolve => setImmediate(resolve));
  ui.flushFrames();
  assert.equal(ui.elements.previewText.textContent, 'Sottotitoli aggiornati');
  ui.deliver({ text: 'Duplicato inatteso', revision: 12 });
  ui.deliver({ text: 'Ancora più vecchio', revision: 10 });
  assert.equal(ui.elements.previewText.textContent, 'Sottotitoli aggiornati');
});

test('corrections replace the cumulative text and clear empties the preview without resetting its font', async () => {
  const ui = await setup({ snapshot: { text: 'primo. secondo', revision: 1 } });
  ui.elements.previewFontIncrease.onclick();
  ui.deliver({ text: 'Primo. Secondo\nTerzo', revision: 2 });
  assert.equal(ui.elements.previewText.textContent, 'Primo. Secondo\nTerzo');
  ui.deliver({ text: '', revision: 3 });
  assert.equal(ui.elements.previewText.textContent, '');
  assert.equal(ui.elements.previewPlaceholder.hidden, false);
  assert.equal(ui.font(), '36px');
  ui.deliver({ text: 'Nuova conferenza', revision: 4 });
  assert.equal(ui.elements.previewText.textContent, 'Nuova conferenza');
  assert.equal(ui.elements.previewPlaceholder.hidden, true);
  assert.equal(ui.font(), '36px');
});

test('invalid snapshots leave the current subtitles intact', async () => {
  const ui = await setup({ snapshot: { text: 'Ultimi sottotitoli', revision: 2 } });
  for (const snapshot of [null, {}, { text: null, revision: 3 }, { text: 'x', revision: -1 },
    { text: 'x', revision: 3.5 }, { text: 'x', revision: '4' }, { text: 'x', revision: Infinity }]) {
    ui.deliver(snapshot);
  }
  assert.equal(ui.elements.previewText.textContent, 'Ultimi sottotitoli');
  ui.deliver({ text: 'Correzione valida', revision: 3 });
  assert.equal(ui.elements.previewText.textContent, 'Correzione valida');
});

test('font controls clamp at both bounds and re-enable the opposite direction', async () => {
  const ui = await setup();
  assert.equal(ui.font(), '32px');
  for (let i = 0; i < 30; i++) ui.elements.previewFontIncrease.onclick();
  assert.equal(ui.font(), '96px');
  assert.equal(ui.elements.previewFontIncrease.disabled, true);
  assert.equal(ui.elements.previewFontDecrease.disabled, false);
  ui.elements.previewFontDecrease.onclick();
  assert.equal(ui.font(), '92px');
  assert.equal(ui.elements.previewFontIncrease.disabled, false);
  for (let i = 0; i < 30; i++) ui.elements.previewFontDecrease.onclick();
  assert.equal(ui.font(), '16px');
  assert.equal(ui.elements.previewFontDecrease.disabled, true);
  assert.equal(ui.elements.previewFontIncrease.disabled, false);
  ui.elements.previewFontIncrease.onclick();
  assert.equal(ui.font(), '20px');
  assert.equal(ui.elements.previewFontDecrease.disabled, false);
});

test('new text, font changes and window resizing keep the latest lines visible after layout', async () => {
  const ui = await setup();
  const viewport = ui.elements.previewViewport;
  viewport.scrollTop = 0;
  ui.deliver({ text: 'Una trascrizione lunga', revision: 1 });
  ui.deliver({ text: 'Una trascrizione lunga con una correzione', revision: 2 });
  viewport.scrollHeight = 1200;
  assert.equal(ui.frames.length, 1, 'a burst of updates needs only one scroll after layout');
  ui.flushFrames();
  assert.equal(viewport.scrollTop, 1200);
  viewport.scrollTop = 0;
  ui.elements.previewFontIncrease.onclick();
  viewport.scrollHeight = 1500;
  ui.flushFrames();
  assert.equal(viewport.scrollTop, 1500);
  assert.equal(ui.observers[0].target, viewport);
  viewport.scrollTop = 0;
  ui.observers[0].callback();
  viewport.scrollHeight = 1700;
  ui.flushFrames();
  assert.equal(viewport.scrollTop, 1700);
});

test('pause notice is separate from the subtitle text and disappears on resume', async () => {
  const ui = await setup({snapshot: {text: 'Prima', revision: 1}});
  ui.deliver({text: 'Prima', revision: 2, notice: 'Sospesi', resumeHint: 'Riprendi'});
  assert.equal(ui.elements.previewText.textContent, 'Prima');
  assert.equal(ui.elements.previewNotice.hidden, false);
  assert.equal(ui.elements.previewResumeHint.textContent, 'Riprendi');
  ui.deliver({text: '', revision: 3, notice: 'Cancellati e sospesi'});
  assert.equal(ui.elements.previewPlaceholder.hidden, true);
  ui.deliver({text: '', revision: 4, notice: ''});
  assert.equal(ui.elements.previewNotice.hidden, true);
  assert.equal(ui.elements.previewPlaceholder.hidden, false);
});
