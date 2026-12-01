import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";
const source = readFileSync(new URL("../frontend/audio-devices.js", import.meta.url), "utf8");
const {replaceMicrophoneTrack, listAudioDevices} = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
const track = kind => ({kind, stopped:false, stop() { this.stopped = true; }});
const stream = tracks => ({
  getTracks:() => tracks.slice(), getAudioTracks:() => tracks.filter(t => t.kind === "audio"),
  removeTrack(item) { tracks.splice(tracks.indexOf(item), 1); }, addTrack(item) { tracks.push(item); }
});

async function withCapture(capture, action) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis,"navigator");
  Object.defineProperty(globalThis,"navigator",{configurable:true,value:{mediaDevices:{getUserMedia:capture}}});
  try { await action(); }
  finally {
    if (descriptor) Object.defineProperty(globalThis,"navigator",descriptor);
    else delete globalThis.navigator;
  }
}

test("microphone replacement keeps the reserved video track alive", async () => {
  const old = track("audio"), video = track("video"), next = track("audio");
  const current = stream([old, video]);
  await withCapture(async () => stream([next]), async () => {
    const result = await replaceMicrophoneTrack({stream:current, deviceId:"new", isCurrent:() => true,
      sender:{async replaceTrack(item) { assert.equal(item, next); }}});
    assert.equal(result, next);
    assert.deepEqual(current.getTracks(), [video, next]);
    assert.equal(old.stopped, true);
    assert.equal(video.stopped, false);
  });
});

test("a capture resolved after disconnect releases its microphone without changing streams", async () => {
  const old = track("audio"), next = track("audio"), current = stream([old]);
  await withCapture(async () => stream([next]), async () => {
    const result = await replaceMicrophoneTrack({stream:current, isCurrent:() => false,
      sender:{replaceTrack() { assert.fail("obsolete sender must not be used"); }}});
    assert.equal(result, null);
    assert.equal(next.stopped, true);
    assert.equal(old.stopped, false);
    assert.deepEqual(current.getTracks(), [old]);
  });
});

test("a failed sender replacement releases the new capture and retains the old one", async () => {
  const old = track("audio"), next = track("audio"), current = stream([old]);
  await withCapture(async () => stream([next]), async () => {
    await assert.rejects(replaceMicrophoneTrack({stream:current, isCurrent:() => true,
      sender:{async replaceTrack() { throw new Error("sender closed"); }}}), /sender closed/);
    assert.equal(next.stopped, true);
    assert.equal(old.stopped, false);
    assert.deepEqual(current.getTracks(), [old]);
  });
});

test("initial enumeration asks permission and refreshes devices before releasing temporary capture", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  let released = false;
  let calls = 0;
  const before = [{kind:"audioinput", deviceId:"default", label:""}];
  const after = [{kind:"audioinput", deviceId:"mic-1", label:"USB microphone"}, {kind:"audiooutput", deviceId:"hp-1", label:"Headphones"}];
  Object.defineProperty(globalThis, "navigator", {configurable:true, value:{mediaDevices:{
    async enumerateDevices() { return ++calls === 1 ? before : after; },
    async getUserMedia() { return {getTracks:() => [{stop() { released = true; }}]}; }
  }}});
  try {
    assert.deepEqual(await listAudioDevices({requestPermission:true, requireInput:true}), after);
    assert.equal(calls, 2);
    assert.equal(released, true);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "navigator", descriptor);
    else delete globalThis.navigator;
  }
});

test("rejected permission still returns the visible audio endpoints", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const visible = [{kind:"audioinput", deviceId:"default", label:""}];
  Object.defineProperty(globalThis, "navigator", {configurable:true, value:{mediaDevices:{
    async enumerateDevices() { return visible; },
    async getUserMedia() { throw new Error("Permission denied"); }
  }}});
  try { assert.deepEqual(await listAudioDevices({requestPermission:true, requireInput:true}), visible); }
  finally {
    if (descriptor) Object.defineProperty(globalThis, "navigator", descriptor);
    else delete globalThis.navigator;
  }
});
