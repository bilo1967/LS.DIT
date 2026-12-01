import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const asModule = source => "data:text/javascript;base64," + Buffer.from(source).toString("base64");

// Exercise real event handlers while replacing only the native Wails boundary.
async function setup({ toggle = [true, false, true], saveError = null } = {}) {
  const elements = Object.fromEntries(['openProjection', 'projectionButtonLabel', 'hideProjectionTitlebar', 'projectionAlwaysOnTop']
    .map(id => [id, { disabled: false, checked: false, attributes: {}, setAttribute(k, v) { this.attributes[k] = v; } }]));
  const events = {}, calls = [], saved = [], failures = [];
  let shown = 0;
  globalThis.document = { getElementById: id => elements[id] };
  globalThis.__projectionMock = {
    Call: { ByName: async (name, ...args) => {
      calls.push([name, ...args]);
      if (name.endsWith('.Toggle')) return toggle.shift();
    } },
    Events: { On: (name, fn) => { events[name] = fn; } },
  };
  const backend = asModule((await readFile(new URL('../frontend/backend.js', import.meta.url), 'utf8'))
    .replace('import { Call } from "/wails/runtime.js";', 'const Call = { ByName: (...args) => globalThis.__projectionMock.Call.ByName(...args) };'));
  const source = (await readFile(new URL('../frontend/projection-window.js', import.meta.url), 'utf8'))
    .replace('import { Events } from "/wails/runtime.js";', 'const Events = { On: (...args) => globalThis.__projectionMock.Events.On(...args) };')
    .replace('"./backend.js"', JSON.stringify(backend));
  const { initProjectionWindow } = await import(asModule(source));
  const controller = initProjectionWindow({
    onShown: () => { shown++; },
    savePreference: async value => { if (saveError) throw saveError; saved.push(value); },
    failure: (message, error) => failures.push([message, error]),
  });
  return { controller, elements, events, calls, saved, failures, shown: () => shown };
}

test('toggle shows, hides and reveals the same projection without resetting video', async () => {
  const ui = await setup();
  for (let i = 0; i < 3; i++) await ui.elements.openProjection.onclick();
  assert.deepEqual(ui.calls.map(call => call[0]), Array(3).fill('github.com/bilo1967/LS.DIT/internal/desktop.ProjectionService.Toggle'));
  assert.equal(ui.shown(), 2);
  assert.equal(ui.elements.projectionButtonLabel.textContent, 'Nascondi finestra di proiezione');
  assert.equal(ui.elements.openProjection.disabled, false);
  ui.events['sadit:projection:visibility']({ data: { visible: false } });
  assert.equal(ui.elements.projectionButtonLabel.textContent, 'Mostra finestra di proiezione');
  assert.equal(ui.elements.openProjection.attributes['aria-pressed'], 'false');
});

test('automatic video arrival opens rather than toggling an existing view off', async () => {
  const ui = await setup();
  await ui.controller.show();
  await ui.controller.show();
  assert.deepEqual(ui.calls.map(call => call[0]), Array(2).fill('github.com/bilo1967/LS.DIT/internal/desktop.ProjectionService.Open'));
  assert.equal(ui.shown(), 2);
});

test('titlebar preference is loaded and changes are saved', async () => {
  const ui = await setup();
  await ui.controller.applyPreference({ room: { hideProjectionTitlebar: true } });
  assert.equal(ui.elements.hideProjectionTitlebar.checked, true);
  assert.deepEqual(ui.calls[0], ['github.com/bilo1967/LS.DIT/internal/desktop.ProjectionService.SetTitlebarHidden', true]);
  assert.deepEqual(ui.saved, []);
  ui.elements.hideProjectionTitlebar.checked = false;
  await ui.elements.hideProjectionTitlebar.onchange();
  assert.deepEqual(ui.saved, [{ hideProjectionTitlebar: false }]);
  assert.deepEqual(ui.calls.at(-1), ['github.com/bilo1967/LS.DIT/internal/desktop.ProjectionService.SetTitlebarHidden', false]);
});

test('a failed save restores both the checkbox and the native titlebar', async () => {
  const ui = await setup({ saveError: new Error('Cannot write preferences') });
  await ui.controller.applyPreference({ room: {} });
  ui.elements.hideProjectionTitlebar.checked = true;
  await ui.elements.hideProjectionTitlebar.onchange();
  assert.equal(ui.elements.hideProjectionTitlebar.checked, false);
  assert.equal(ui.elements.hideProjectionTitlebar.disabled, false);
  assert.deepEqual(ui.calls.slice(-2), [['github.com/bilo1967/LS.DIT/internal/desktop.ProjectionService.SetTitlebarHidden', true],
    ['github.com/bilo1967/LS.DIT/internal/desktop.ProjectionService.SetTitlebarHidden', false]]);
  assert.equal(ui.failures.length, 1);
});

test('always-on-top preference is applied and persisted independently',async()=>{
 const ui=await setup();
 await ui.controller.applyPreference({room:{hideProjectionTitlebar:false,projectionAlwaysOnTop:true}});
 assert.equal(ui.elements.projectionAlwaysOnTop.checked,true);
 assert.deepEqual(ui.calls.at(-1),['github.com/bilo1967/LS.DIT/internal/desktop.ProjectionService.SetAlwaysOnTop',true]);
 ui.elements.projectionAlwaysOnTop.checked=false;
 await ui.elements.projectionAlwaysOnTop.onchange();
 assert.deepEqual(ui.calls.at(-1),['github.com/bilo1967/LS.DIT/internal/desktop.ProjectionService.SetAlwaysOnTop',false]);
 assert.deepEqual(ui.saved,[{projectionAlwaysOnTop:false}]);
});
test('failed always-on-top save restores the checkbox and native state',async()=>{
 const ui=await setup({saveError:new Error('Cannot save')});
 await ui.controller.applyPreference({room:{}});
 ui.elements.projectionAlwaysOnTop.checked=true;
 await ui.elements.projectionAlwaysOnTop.onchange();
 assert.equal(ui.elements.projectionAlwaysOnTop.checked,false);
 assert.equal(ui.elements.projectionAlwaysOnTop.disabled,false);
 assert.deepEqual(ui.calls.slice(-2),[
  ['github.com/bilo1967/LS.DIT/internal/desktop.ProjectionService.SetAlwaysOnTop',true],
  ['github.com/bilo1967/LS.DIT/internal/desktop.ProjectionService.SetAlwaysOnTop',false]
 ]);
 assert.equal(ui.failures.length,1);
});
