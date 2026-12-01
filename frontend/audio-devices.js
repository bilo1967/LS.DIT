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
