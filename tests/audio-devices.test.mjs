import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";
const source = readFileSync(new URL("../frontend/audio-devices.js", import.meta.url), "utf8");
const {replaceMicrophoneTrack} = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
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
