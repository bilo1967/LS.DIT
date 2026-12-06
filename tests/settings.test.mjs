// Exercise persistence ordering and dialog application through real controllers.
import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";
const asModule = source => "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const backend = asModule(readFileSync(new URL("../frontend/backend.js", import.meta.url), "utf8")
  .replace('import { Call } from "/wails/runtime.js";',
    'const Call = {ByName:(...args)=>globalThis.__settingsNativeCall(...args)};'));
const audioDevices = asModule(readFileSync(new URL("../frontend/audio-devices.js", import.meta.url), "utf8"));
const {initSettings} = await import(asModule(readFileSync(new URL("../frontend/settings.js", import.meta.url), "utf8")
  .replace('"./backend.js"', JSON.stringify(backend))
  .replace('"./audio-devices.js"', JSON.stringify(audioDevices))));
const tick = () => new Promise(resolve => setImmediate(resolve));

async function setup({save = async () => {}, chooseDevice = async () => {},
  role = "room", setInterpreterMicrophone = async () => {}, active = false, log = () => {}} = {}) {
  const elements = {};
  globalThis.document = {getElementById:id => elements[id] ||= {
    value:"", children:[], listeners:{}, textContent:"", closed:false,
    addEventListener(name, fn) { this.listeners[name] = fn; },
    close() { this.closed = true; }
  }};
  const preferences = {common:{role}, interpreter:{microphoneId:"", outputDeviceId:""}, room:{inputDeviceId:"old"}};
  const calls = [];
  globalThis.__settingsNativeCall = async (name, value) => {
    const method = name.split(".").at(-1);
    if (method === "LoadSignaling") return {host:"host", port:443, path:"/", secure:true, iceServers:[]};
    if (method === "LoadPreferences") return preferences;
    if (method === "LoadKroko") return {model:"64"};
    calls.push([method, structuredClone(value)]);
    if (method === "SavePreferences") await save(value);
  };
  const controller = await initSettings({
    setSignaling() {}, setPreferences() {}, getRole:() => role, chooseDevice,
    setInterpreterMicrophone, isKrokoActive:() => active, log
  });
  return {controller, elements, preferences, calls};
}

test("preference saves serialize and merge against committed values", async () => {
  let release;
  let count = 0;
  const ui = await setup({save:async () => { if (++count === 1) await new Promise(resolve => { release = resolve; }); }});
  const first = ui.controller.savePrefs({room:{inputDeviceId:"new"}});
  const second = ui.controller.savePrefs({room:{projectionAlwaysOnTop:true}});
  await tick();
  assert.equal(ui.calls.length, 1);
  assert.equal(ui.preferences.room.inputDeviceId, "old");
  release();
  await Promise.all([first, second]);
  assert.deepEqual(ui.calls.at(-1)[1].room, {inputDeviceId:"new", projectionAlwaysOnTop:true});
  assert.equal(ui.preferences.room.inputDeviceId, "new");
  assert.equal(ui.preferences.room.projectionAlwaysOnTop, true);
});

test("failed preference saves preserve the cache and do not block later saves", async () => {
  let count = 0;
  const ui = await setup({save:async () => { if (++count === 1) throw new Error("cannot save"); }});
  await assert.rejects(ui.controller.savePrefs({room:{inputDeviceId:"invalid"}}), /cannot save/);
  assert.equal(ui.preferences.room.inputDeviceId, "old");
  await ui.controller.savePrefs({room:{projectionAlwaysOnTop:true}});
  assert.deepEqual(ui.calls.at(-1)[1].room, {inputDeviceId:"old", projectionAlwaysOnTop:true});
});

test("the settings dialog awaits room device application and reports failures", async () => {
  const devices = [];
  const ui = await setup({chooseDevice:async id => { devices.push(id); throw new Error("microphone unavailable"); }});
  for (const [id, value] of Object.entries({peerHost:"host", peerPort:"443", peerPath:"/", settingsDevice:"new",
    settingsMicrophone:"", settingsKrokoModel:"64"})) document.getElementById(id).value = value;
  document.getElementById("peerSecure").checked = true;
  document.getElementById("iceRows");
  document.getElementById("settingsDialog");
  await ui.elements.settingsForm.listeners.submit({preventDefault() {}});
  assert.deepEqual(devices, ["new"]);
  assert.equal(ui.elements.settingsDialog.closed, false);
  assert.match(ui.elements.settingsError.textContent, /microphone unavailable/);
});


test("saving network settings does not reacquire an unchanged microphone", async () => {
  const ui = await setup({chooseDevice:async () => { assert.fail("unchanged device must stay active"); }});
  for (const [id, value] of Object.entries({peerHost:"new-host", peerPort:"443", peerPath:"/", settingsDevice:"old",
    settingsMicrophone:"", settingsKrokoModel:"64"})) document.getElementById(id).value = value;
  document.getElementById("peerSecure").checked = true;
  document.getElementById("iceRows");
  document.getElementById("settingsDialog");
  await ui.elements.settingsForm.listeners.submit({preventDefault() {}});
  assert.equal(ui.elements.settingsDialog.closed, true);
});


// Fill only fields read during submission; the browser supplies the real controls.
function dialogValues(device = "new", microphone = "") {
  for (const [id, value] of Object.entries({peerHost:"host", peerPort:"443", peerPath:"/", settingsDevice:device,
    settingsMicrophone:microphone, settingsKrokoModel:"64"})) document.getElementById(id).value = value;
  document.getElementById("peerSecure").checked = true;
  document.getElementById("iceRows");
  document.getElementById("settingsDialog");
}
const submit = ui => ui.elements.settingsForm.listeners.submit({preventDefault() {}});

test("saving again retries a failed microphone selection before committing it", async () => {
  const devices = [];
  let activeDevice = "old";
  const ui = await setup({chooseDevice:async id => {
    devices.push(id);
    if (devices.length === 1) throw new Error("microphone unavailable");
    activeDevice = id;
  }});
  dialogValues();
  await submit(ui);
  assert.equal(activeDevice, "old");
  assert.equal(ui.preferences.room.inputDeviceId, "old");
  assert.equal(ui.calls.filter(([method]) => method === "SavePreferences").length, 0);
  assert.equal(ui.elements.settingsDialog.closed, false);
  await submit(ui);
  assert.deepEqual(devices, ["new", "new"]);
  assert.equal(activeDevice, "new");
  assert.equal(ui.preferences.room.inputDeviceId, "new");
  assert.equal(ui.elements.settingsDialog.closed, true);
});

test("failed preference persistence restores the active device and permits retry", async () => {
  const devices = [];
  let activeDevice = "old", attempts = 0;
  const ui = await setup({
    chooseDevice:async id => { devices.push(id); activeDevice = id; },
    save:async () => { if (++attempts === 1) throw new Error("disk unavailable"); }
  });
  dialogValues();
  await submit(ui);
  assert.deepEqual(devices, ["new", "old"]);
  assert.equal(activeDevice, "old");
  assert.equal(ui.preferences.room.inputDeviceId, "old");
  assert.match(ui.elements.settingsError.textContent, /disk unavailable/);
  await submit(ui);
  assert.deepEqual(devices, ["new", "old", "new"]);
  assert.equal(activeDevice, "new");
  assert.equal(ui.preferences.room.inputDeviceId, "new");
  assert.equal(ui.elements.settingsDialog.closed, true);
});

test("failed interpreter preference persistence restores microphone and output", async () => {
  const applied = [];
  const ui = await setup({role:"interpreter",
    chooseDevice:async id => { applied.push(["output", id]); },
    setInterpreterMicrophone:async id => { applied.push(["microphone", id]); },
    save:async () => { throw new Error("disk unavailable"); }
  });
  dialogValues("headphones", "microphone");
  await submit(ui);
  assert.deepEqual(applied, [["output", "headphones"], ["microphone", "microphone"],
    ["microphone", ""], ["output", ""]]);
  assert.deepEqual(ui.preferences.interpreter, {microphoneId:"", outputDeviceId:""});
  assert.equal(ui.elements.settingsDialog.closed, false);
});

test("rollback failures remain visible without committing the failed preference", async () => {
  const ui = await setup({
    chooseDevice:async id => { if (id === "old") throw new Error("old microphone unavailable"); },
    save:async () => { throw new Error("disk unavailable"); }
  });
  dialogValues();
  await submit(ui);
  assert.equal(ui.preferences.room.inputDeviceId, "old");
  assert.equal(ui.elements.settingsDialog.closed, false);
  assert.match(ui.elements.settingsError.textContent, /disk unavailable.*ripristino.*old microphone unavailable/);
});

test("changing model together with a live microphone still requires explicit restart",async()=>{
 const messages=[];
 const ui=await setup({role:"interpreter",active:true,log:message=>messages.push(message)});
 dialogValues("","new");
 document.getElementById("settingsKrokoModel").value="128";
 await submit(ui);
 assert.equal(ui.elements.settingsDialog.closed,true);
 assert(messages.some(message=>message.includes("interrompere e riavviare")));
 assert.equal(ui.preferences.interpreter.microphoneId,"new");
});
