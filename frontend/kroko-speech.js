// Kroko recognition controller: one native stream and a replaceable microphone per session.
// Subtitle snapshots are cumulative; log entries contain only the changed tail.
import { Stream } from "/wails/runtime.js";
import { createKrokoAssembler, createOperationalParser } from "./kroko-assembler.js";

// A later segment can replace the preceding command or punctuation. Logging the
// complete snapshot in that case duplicates all earlier subtitles in the panel.
function changedTail(before, after) {
  let offset = 0;
  while (offset < before.length && offset < after.length && before[offset] === after[offset]) offset++;
  return after.slice(offset).trimStart();
}

// Wire recognition controls without owning the peer connection or projection.
export function initKrokoSpeech({button, status = {textContent:""}, interim = {textContent:""}, log,
  getCommands = () => [], onTranscript = () => {}, onInterim = () => {}, onListeningChange = () => {}, onPublishingChange = () => {}, onPreview = () => {}, onClear = () => {}}) {
  let desired = false, loading = false, listening = false, hasStarted = false;
  let finalText = "", revision = 0, microphoneId = "", publishing = true;
  let currentSession = null, clearedWhilePaused = false;
  let previewRevision = 0;
  let afterResume = false;
  const assembler = createKrokoAssembler(getCommands);
  const decoder = new TextDecoder();
  const isCurrent = session => desired && currentSession === session;
  const show = () => {
    button.textContent = loading ? "Caricamento Kroko..." :
      desired ? "Interrompi riconoscimento" : "Avvia riconoscimento";
    button.disabled = loading;
    button.classList?.toggle("is-loading", loading);
    button.classList?.toggle("recognition-running", desired && !loading);
    button.classList?.toggle("recognition-stopped", !desired && !loading);
    button.setAttribute?.("aria-busy", String(loading));
  };
  const clearPartial = () => { interim.textContent = ""; onInterim(""); };
  const previewSnapshot = () => ({final:finalText, revision:previewRevision,
    notice: publishing ? "" : (clearedWhilePaused ? "Hai cancellato lo schermo ma i sottotitoli sono ancora sospesi." : "Hai sospeso l’invio dei sottotitoli."),
    resumeHint: publishing ? "" : resumeHint()});
  function resumeHint() {
    const triggers = getCommands().filter(item => item.r === "%RESUME%" && item.t.trim()).map(item => "«" + item.t.trim() + "»");
    return (triggers.length ? "Pronuncia " + triggers.join(" oppure ") + " oppure premi" : "Premi") + " il pulsante Riprendi invio.";
  }
  function preview() { previewRevision++; onPreview(previewSnapshot()); }
  const emit = () => { onTranscript({type:"transcript", revision:++revision, final:finalText}); preview(); };

  // Clearing preserves revision order so the remote projection accepts it.
  function clear(resetParser = true) {
    if (resetParser) parser.reset();
    assembler.reset();
    finalText = "";
    afterResume = false;
    clearedWhilePaused = !publishing;
    clearPartial();
    emit();
    onClear(revision);
  }

  // Suspended results remain visible locally and never enter subtitle history.
  function setPublishing(enabled, resetParser = true) {
    enabled = !!enabled;
    if (enabled === publishing) return;
    if (resetParser) parser.reset();
    if (!enabled) assembler.seal();
    publishing = enabled;
    afterResume = enabled;
    clearedWhilePaused = false;
    onPublishingChange(publishing);
    preview();
  }

  // Detach the session before closing resources: late callbacks belong to it,
  // even if the user has already started another microphone/model session.
  function stop() {
    const wasActive = desired;
    const session = currentSession;
    parser.reset();
    currentSession = null;
    desired = loading = false;
    if (listening) { listening = false; onListeningChange(false); }
    // A stopped session must never leave the next one silently suspended.
    setPublishing(true, false);
    show();
    clearPartial();
    status.textContent = "Riconoscimento interrotto";
    if (wasActive) log("Riconoscimento interrotto", "", "recognition-stopped");
    session?.source?.disconnect();
    session?.worklet?.disconnect();
    session?.mute?.disconnect();
    session?.audio?.close().catch(() => {});
    session?.microphone?.getTracks().forEach(track => track.stop());
    session?.stream?.close();
  }

  // Publish corrected snapshots, but never replay the unchanged history in log.
  function commitText(text) {
    let raw = String(text ?? "");
    if (!raw) return;
    if (!publishing) {
      log(raw, "", "transcript");
      return;
    }
    const before = finalText;
    if (afterResume && raw.trim()) {
      // Do not join the first resumed word to the last word before the pause.
      if (before && !/\s$/u.test(before) && /^[\p{L}\p{N}]/u.test(raw)) raw = " " + raw;
      afterResume = false;
    }
    finalText = assembler.push(raw);
    if (finalText === before) return;
    const difference = changedTail(before, finalText);
    if (difference) log(difference, "", "transcript");
    emit();
  }

  const parser = createOperationalParser(getCommands, commitText, action => {
    log("Comando operativo " + action, "", "info");
    if (action === "%CLS%") clear(false);
    else if (action === "%PAUSE%") setPublishing(false, false);
    else if (action === "%RESUME%") setPublishing(true, false);
  });

  // Use the same capture constraints for startup and live device replacement.
  function captureMicrophone(id) {
    return navigator.mediaDevices.getUserMedia({audio:{
      ...(id ? {deviceId:{exact:id}} : {}),
      echoCancellation:false, noiseSuppression:false, autoGainControl:false
    }, video:false});
  }

  // Acquire hardware only after the server is ready; check ownership after each
  // asynchronous operation so a canceled startup cannot capture into a new one.
  // A change during startup waits for this promise, not for another decoder.
  async function activateMicrophone(session) {
    try {
      status.textContent = "Kroko: attivazione microfono...";
      const id = microphoneId;
      const microphone = await captureMicrophone(id);
      if (!isCurrent(session)) { microphone.getTracks().forEach(track => track.stop()); return; }
      session.microphone = microphone;
      session.captureId = id;
      const audio = new AudioContext();
      session.audio = audio;
      await audio.audioWorklet.addModule("./kroko-worklet.js");
      if (!isCurrent(session)) return;
      const worklet = new AudioWorkletNode(audio, "kroko-audio", {
        numberOfInputs:1, numberOfOutputs:1, outputChannelCount:[1]
      });
      session.worklet = worklet;
      session.mute = audio.createGain();
      session.mute.gain.value = 0;
      worklet.connect(session.mute).connect(audio.destination);
      worklet.port.onmessage = event => {
        const stream = session.stream;
        if (isCurrent(session) && stream.readyState === stream.OPEN && stream.bufferedAmount < 256000)
          stream.send(event.data);
      };
      session.source = audio.createMediaStreamSource(microphone);
      session.source.connect(worklet);
      await audio.resume();
      if (!isCurrent(session)) return;
      listening = true;
      onListeningChange(true);
      log(hasStarted ? "Riconoscimento ripreso" : "Riconoscimento avviato", "", "recognition-running");
      hasStarted = true;
      log("Kroko: microfono attivo, riconoscimento in corso", "", "info");
      status.textContent = "Kroko attivo · ascolto in corso";
    } catch (error) {
      if (!isCurrent(session)) return;
      log("Microfono Kroko: " + error.message, "", "error");
      stop();
    }
  }

  // Present download/load progress without treating it as recognition output.
  function showProgress(packet) {
    const model = String(packet.model ?? "?");
    if (packet.phase === "start") log("Scaricamento modello Kroko " + model + " ...", "", "info");
    else if (packet.phase === "complete") log("Modello Kroko " + model + " scaricato", "", "info");
    else if (packet.phase === "cached") {
      log("Modello Kroko " + model + " già presente sul PC", "", "info");
      status.textContent = "Modello locale disponibile";
    } else if (packet.phase === "resident") {
      log("Kroko: riutilizzo del modello " + model + " già caricato", "", "info");
      status.textContent = "Modello già caricato";
    } else if (packet.phase === "starting") {
      log("Kroko: avvio motore locale...", "", "info");
      status.textContent = "Avvio Kroko...";
    } else if (packet.phase === "initializing") {
      log("Kroko: caricamento e inizializzazione modello...", "", "info");
      status.textContent = "Inizializzazione Kroko...";
    } else if (packet.phase === "waiting") {
      log("Kroko: inizializzazione in corso (" + packet.bytes + " s)...", "", "info");
      status.textContent = "Inizializzazione Kroko (" + packet.bytes + " s)...";
    } else if (packet.phase === "connected") {
      log("Kroko: motore locale collegato", "", "info");
      status.textContent = "Kroko collegato";
    } else status.textContent = "Download Kroko " + model + ": " + Math.round((packet.bytes || 0) / 1048576) + " MB";
  }

  // Open the native transport and bind every callback to this session identity.
  async function start() {
    if (desired) return;
    desired = loading = true;
    show();
    status.textContent = "Caricamento Kroko…";
    const session = {started:performance.now()};
    currentSession = session;
    try {
      const stream = Stream("kroko-audio");
      session.stream = stream;
      stream.onmessage = async event => {
        let packet;
        try { packet = JSON.parse(decoder.decode(event.data)); } catch { return; }
        if (!isCurrent(session) || !packet || typeof packet !== "object") return;
        if (packet.type === "error") { log("Kroko: " + packet.message, "", "error"); stop(); return; }
        if (packet.type === "download") { showProgress(packet); return; }
        if (packet.type === "final") { parser.push(packet.tokenText ?? packet.text); clearPartial(); return; }
        if (packet.type === "interim") { interim.textContent = packet.text; onInterim(packet.text); return; }
        if (packet.type !== "ready" || !loading) return;
        loading = false;
        show();
        log("Kroko pronto (modello " + (packet.model ?? "?") + " caricato)",
          "Caricamento modello e stream: " + (packet.loadMs ?? "?") + " ms · attesa totale: " +
          Math.round(performance.now() - session.started) + " ms", "info");
        session.activation = activateMicrophone(session);
        await session.activation;
      };
      stream.onerror = () => {
        if (isCurrent(session)) { log("Connessione con Kroko interrotta", "", "error"); stop(); }
      };
      stream.onclose = () => {
        if (isCurrent(session)) { log("Stream Kroko chiuso", "", "error"); stop(); }
      };
    } catch (error) {
      if (isCurrent(session)) { log("Kroko: " + error.message, "", "error"); stop(); }
    }
  }

  // Acquire before detaching the old source. The existing AudioContext,
  // worklet, Wails stream and decoder survive, including pending voice commands.
  async function replaceCapture(session, next) {
    if (session.activation) await session.activation;
    if (!isCurrent(session)) throw new Error("Riconoscimento interrotto durante il cambio microfono.");
    if (!session.source) { microphoneId = next; return; }
    if (session.captureId === next) { microphoneId = next; return; }
    const replacement = await captureMicrophone(next);
    if (!isCurrent(session)) {
      replacement.getTracks().forEach(track => track.stop());
      throw new Error("Riconoscimento interrotto durante il cambio microfono.");
    }
    const oldSource = session.source;
    const oldMicrophone = session.microphone;
    let source;
    try {
      source = session.audio.createMediaStreamSource(replacement);
      // Disconnect first so the worklet never receives two microphones together.
      oldSource.disconnect();
      try { source.connect(session.worklet); }
      catch (error) { oldSource.connect(session.worklet); throw error; }
    } catch (error) {
      source?.disconnect();
      replacement.getTracks().forEach(track => track.stop());
      throw error;
    }
    session.source = source;
    session.microphone = replacement;
    session.captureId = next;
    microphoneId = next;
    oldMicrophone.getTracks().forEach(track => track.stop());
    log("Microfono Kroko modificato", "", "info");
  }

  // Serialize changes within the session. A pending request from an old
  // session cannot modify a new one or the saved device selection.
  async function setMicrophoneId(id) {
    const next = String(id || "");
    const session = currentSession;
    if (!session || !session.activation) {
      microphoneId = next;
      return;
    }
    const task = (session.captureChange || Promise.resolve()).catch(() => {})
      .then(() => replaceCapture(session, next));
    session.captureChange = task;
    try { await task; }
    catch (error) {
      if (isCurrent(session)) log("Cambio microfono Kroko: " + error.message, "", "error");
      throw error;
    }
  }
  button.onclick = () => desired ? stop() : start();
  show();
  status.textContent = "Pronto · Kroko italiano (locale)";
  return {start, stop, clear, setPublishing, setMicrophoneId, supported:true,
    get active() { return desired; }, previewSnapshot, snapshot:() => ({final:finalText, revision})};
}
