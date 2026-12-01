// Enumerate audio endpoints before a session starts. WebView2 may suppress
// non-default devices and labels until microphone permission is granted.
export async function listAudioDevices({requestPermission = false, requireInput = false} = {}) {
  let devices = await navigator.mediaDevices.enumerateDevices();
  const inputs = devices.filter(d => d.kind === "audioinput" && d.deviceId && d.deviceId !== "default");
  const unnamed = devices.some(d => (d.kind === "audioinput" || d.kind === "audiooutput") && !d.label);
  if (requestPermission && (unnamed || (requireInput && inputs.length === 0))) {
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({audio:true, video:false});
      devices = await navigator.mediaDevices.enumerateDevices();
    } catch { // Permission may be denied: still show the endpoints we can see.
    } finally {
      stream?.getTracks().forEach(track => track.stop());
    }
  }
  return devices;
}

// Replace a live room microphone without dropping the reserved video track.

// A device prompt may outlive its peer session. Release late captures and leave
// the current stream intact unless both the prompt and replaceTrack still belong.
export async function replaceMicrophoneTrack({stream, sender, deviceId, isCurrent}) {
  const replacement = await navigator.mediaDevices.getUserMedia({
    audio:deviceId ? {deviceId:{exact:deviceId}} : true, video:false
  });
  const release = () => replacement.getTracks().forEach(track => track.stop());
  if (!isCurrent()) { release(); return null; }
  const track = replacement.getAudioTracks()[0];
  try { await sender.replaceTrack(track); }
  catch (error) { release(); throw error; }
  if (!isCurrent()) { release(); return null; }
  for (const old of stream.getAudioTracks()) { stream.removeTrack(old); old.stop(); }
  stream.addTrack(track);
  return track;
}
