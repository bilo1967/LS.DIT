// LS.DIT - one desktop app, two roles, compact interface, PeerJS and local projection.
import { Events } from "/wails/runtime.js";
import { callService } from "./backend.js";
import { initSessionLog } from "./session-log.js";
import { replaceMicrophoneTrack, listAudioDevices } from "./audio-devices.js";
import { initSettings } from "./settings.js";
import { initProjectionWindow } from "./projection-window.js";
import { initInterpreterPreview } from "./interpreter-preview-window.js";
import { initKrokoSpeech } from "./kroko-speech.js";
import { initVoiceCommands } from "./voice-commands.js";

const $ = id => document.getElementById(id);
let role = null;
let signaling = null, preferences = {};
let savePrefs = async () => {};
const sessionLog = initSessionLog({element:$("log"), getRole:() => role});
const {log, interim:logInterim, persist:persistLog} = sessionLog;
let peer = null, data = null, media = null;
let localStream = null, remoteStream = null;
let deviceRefreshRevision = 0;
let deviceInitialization = Promise.resolve();
let busy = false;
let sessionMode = null; // interpreter: external | integrated
let roomMode = null; // room: mode announced by the interpreter
let roomMediaStarted = false;
let roomPeerId = null;
let roomTranscriptRevision = -1;
let roomTranscript = {final:"",revision:0};
let subtitleTransmissionSuspended = false;
let recognitionListening = false;
let remoteRecognitionListening = false;
let remoteSubtitlesSuspended = false;
let transmissionIndicatorTimer = null;
let voiceCommands = {get: () => []};
let switchingSharing = false;
let projectionPC = null;
let pendingProjectionICE = [];
let projectionHandshakeTimer = null;
let projectionConnected = false;
let projectionSession = null;
let videoStatsTimer = null;
let projectionProbeCount = 0;
let reserveVideoTimer = null;
const projectionEmit = (name, payload={}) => Events.Emit("sadit:projection:" + name, payload)
  .catch(error => log("Errore di comunicazione con la proiezione.", error.message, "error"));

const projectionWindow = initProjectionWindow({
  onShown: () => { if (remoteStream && !projectionConnected) probeProjection(); },
  savePreference: partial => savePrefs({room:partial}),
  failure,
});
const interpreterPreview = initInterpreterPreview({
  button: $("toggleInterpreterPreview"),
  getSnapshot: () => speech.previewSnapshot(),
  failure: (message, error) => log(message, error.message, "error"),
});

// Preserve the exact outgoing subtitle snapshot in the portable diagnostic JSONL.
function recordSubtitlePacket(type, payload) {
  callService("KrokoDiagnosticsService", "RecordTransmission", JSON.stringify({type, payload}))
    .catch(error => log("Diagnostica Kroko non scritta.", error.message, "error"));
}
// Send complete, revisioned subtitle snapshots only to the active integrated session.
function sendSubtitlePacket(payload) {
  if (role !== "interpreter" || sessionMode !== "integrated" || !data?.open) return;
  data.send(payload);
  recordSubtitlePacket(payload.type, payload);
}
// The green connection dot stays steady. The right-hand glyph pulses only when
// the actual text or video transmission is enabled and its channel is up.
function transmissionMode() {
  if (!data?.open) return null;
  const mode = role === "interpreter" ? sessionMode : roomMode;
  if (mode === "integrated") {
    const running = role === "interpreter" ? recognitionListening : remoteRecognitionListening;
    const suspended = role === "interpreter" ? subtitleTransmissionSuspended : remoteSubtitlesSuspended;
    return running && !suspended ? "text" : null;
  }
  if (mode !== "external" || !media?.peerConnection || media.peerConnection.connectionState !== "connected")
    return null;
  const tracks = role === "interpreter"
    ? localStream?.getVideoTracks()
    : remoteStream?.getVideoTracks();
  return tracks?.some(track => track.readyState === "live" && !track.muted && track.enabled) ? "video" : null;
}
// Reflect actual media/transcription activity without changing connection state.
function updateTransmissionIndicator() {
  const indicator = $("transmissionIndicator");
  const mode = transmissionMode();
  indicator.classList.toggle("hidden", !mode);
  indicator.classList.toggle("video", mode === "video");
  indicator.setAttribute("aria-label", mode === "text" ? "Trasmissione sottotitoli attiva" : "Trasmissione video attiva");
  indicator.title = mode === "text" ? "Trasmissione sottotitoli attiva" : "Trasmissione video attiva";
}
// Tell the room whether recognition and subtitle publication are active.
function sendSubtitleState() {
  if (role !== "interpreter" || sessionMode !== "integrated" || !data?.open) return;
  data.send({type:"subtitle-state",recognition:recognitionListening,suspended:subtitleTransmissionSuspended});
}
// Keep the pause button and transmission indicator aligned.
function updateSubtitleTransmissionButton() {
  const button = $("suspendSubtitles");
  button.disabled = !recognitionListening;
  button.textContent = subtitleTransmissionSuspended ? "Riprendi invio" : "Sospendi invio";
  button.setAttribute("aria-pressed", String(subtitleTransmissionSuspended));
  updateTransmissionIndicator();
}

// Show a user-facing error in both the status area and diagnostic log.
function failure(description, error) {
  log(description, error?.message || String(error || ""), "error");
  setStatus(description, "error");
}
// Update the shared connection status and its activity indicator.
function setStatus(label, kind = "") {
  $("connLabel").textContent = label;
  $("statusText").textContent = label;
  $("connDot").className = "dot " + kind;
  updateTransmissionIndicator();
}
// Enable session controls while keeping audio-device selection available.
function connectionActive(yes) {
  $("changeSharing").classList.toggle("hidden", !(yes && role === "interpreter" && sessionMode === "external"));
  $("stopSharing").classList.toggle("hidden", !(yes && role === "interpreter" && sessionMode === "external"));
  $("pinInput").disabled = yes;
  $("chatText").disabled = !yes;
  $("sendChat").disabled = !yes;
  $("chatPresence").textContent = yes ? "Connessa" : "Non connessa";
  // The room must be able to change its microphone during a session.
  $("deviceSelect").disabled = false;
}
// End the current session before applying the selected role and its devices.
function newRole(next) {
  disconnect(false);
  void interpreterPreview.hide();
  role = next;
  persistLog("StartSession",role);
  $("openVoiceCommands").classList.add("hidden");
  $("roleScreen").classList.add("hidden");
  $("workspace").classList.remove("hidden");
  $("changeRole").classList.remove("hidden");
  $("roleTitle").textContent = role === "interpreter" ? "Interprete · Trasmissione sottotitoli" : "Sala · Ricezione sottotitoli";
  $("interpreterControls").classList.toggle("hidden", role !== "interpreter");
  $("roomControls").classList.toggle("hidden", role !== "room");
  $("deviceLabel").textContent = role === "interpreter" ? "Cuffie" : "Ingresso audio";
  $("deviceIcon").innerHTML = role === "interpreter"
    ? '<svg viewBox="0 0 24 24"><path d="M4 14v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="13" width="4" height="8" rx="2"/><rect x="17" y="13" width="4" height="8" rx="2"/></svg>'
    : '<svg viewBox="0 0 24 24"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v4M7 21h10"/></svg>';
  $("deviceSelect").replaceChildren(new Option("Predefinito", ""));
  // Do not enable a session until saved audio endpoints are enumerated and
  // the interpreter's playback device has been applied.
  for (const id of ["startInterpreter", "startIntegrated", "joinRoom"]) $(id).disabled = true;
  setStatus("Caricamento dispositivi audio");
  deviceInitialization = refreshDevices(true).then(async () => {
    if (role !== next) return;
    if (next === "interpreter") await chooseAudioSink($("deviceSelect").value);
  }).catch(error => {
    if (role === next) log("Inizializzazione audio incompleta; controlla i dispositivi.", error.message, "error");
  }).finally(() => {
    if (role !== next) return;
    if (!busy) {
      for (const id of ["startInterpreter", "startIntegrated", "joinRoom"]) $(id).disabled = false;
      setStatus("Non connesso");
    }
    log(next === "interpreter" ? "Modalità Interprete pronta." : "Modalità Sala pronta.");
  });
  savePrefs({common:{role:next}}).catch(e => log("Non riesco a memorizzare il ruolo.", e.message, "error"));
}
// Build PeerJS configuration from the validated portable settings.
function peerOptions() {
  return {
    host: signaling.host,
    port: signaling.port,
    path: signaling.path,
    secure: signaling.secure,
    debug: 1,
    config: { iceServers: signaling.iceServers || [] },
  };
}
// Discard obsolete peer errors and recover from connection-establishment failures.
function peerFailure(error, originPeer) {
  if (peer !== originPeer) return;
  const type = String(error?.type || "");
  if (type === "peer-unavailable" || type === "network" || type === "server-error" || type === "socket-error") {
    const reason = type === "peer-unavailable"
      ? "PIN non valido oppure Interprete non raggiungibile. Controlla il PIN e riprova."
      : "Il server PeerJS non è raggiungibile. Controlla la rete e riprova.";
    disconnect(false);
    failure(reason, error);
  } else failure("Errore del collegamento PeerJS.", error);
}
// Create a signaling endpoint and bind lifecycle errors to its own identity.
function makePeer(id) {
  if (!window.Peer) throw new Error("La libreria PeerJS non è disponibile. Verifica la connessione Internet.");
  const p = id ? new window.Peer(id, peerOptions()) : new window.Peer(peerOptions());
  p.on("error", e => peerFailure(e, p));
  p.on("disconnected", () => { if (peer === p) setStatus("Signaling disconnesso", "waiting"); });
  p.on("close", () => { if (peer === p) setStatus("Connessione terminata"); });
  return p;
}
// Render chat text without interpreting remote content as HTML.
function addMessage(text, mine = false) {
  const empty = $("messages").querySelector(".empty-chat");
  if (empty) empty.remove();
  const bubble = document.createElement("div");
  bubble.className = "bubble" + (mine ? " mine" : "");
  const content = document.createElement("div");
  content.textContent = text;
  const time = document.createElement("small");
  time.textContent = (mine ? "Tu" : "Controparte") + " · " + new Date().toLocaleTimeString();
  bubble.append(content, time);
  $("messages").append(bubble);
  $("messages").scrollTop = $("messages").scrollHeight;
}
// Own one data channel for chat, mode negotiation and revisioned subtitle snapshots.
function attachData(connection) {
  if (data && data !== connection) { connection.close(); return; }
  data = connection;
  data.on("open", () => {
    if (data !== connection) return;
    if (role === "interpreter" && sessionMode) {
      connection.send({type:"session-mode",mode:sessionMode});
      if (sessionMode === "integrated") {
        sendSubtitleState();
        sendSubtitlePacket({type:"transcript",...speech.snapshot()});
      }
    }
    connectionActive(true);
    setStatus("Collegato alla controparte", "connected");
    clearInterval(transmissionIndicatorTimer);
    transmissionIndicatorTimer=setInterval(updateTransmissionIndicator,1000);
    updateTransmissionIndicator();
    log("Canale chat e segnalazione attivo.");
  });
  data.on("data", payload => {
    if (data !== connection) return;
    if (!payload || typeof payload !== "object") return;
    if (payload.type === "session-end") {
      disconnect(false);
      log("La controparte si è disconnessa.");
      return;
    }
    if (payload.type === "chat" && typeof payload.text === "string") addMessage(payload.text.slice(0, 2000));
    if (role === "room" && payload.type === "session-mode" && !roomMode) {
      if (payload.mode !== "external" && payload.mode !== "integrated") return;
      roomMode = payload.mode;
      updateTransmissionIndicator();
      log(roomMode === "integrated" ? "Modalità riconoscimento integrato: ricezione testo." : "Modalità riconoscimento esterno: ricezione video.");
      startRoomMedia().catch(e => {
        disconnect(false);
        failure("Impossibile inviare l'audio della Sala.",e);
      });
      if (roomMode === "integrated") {
        projectionEmit("text-mode", {mode:"integrated"});
        startProjection().then(() => projectionEmit("text-mode", {mode:"integrated"}))
          .catch(e => failure("Non riesco ad aprire la proiezione testuale.",e));
      }
    }
    if (role === "room" && roomMode === "integrated" && payload.type === "subtitle-state" &&
        typeof payload.recognition === "boolean" && typeof payload.suspended === "boolean") {
      remoteRecognitionListening = payload.recognition;
      remoteSubtitlesSuspended = payload.suspended;
      updateTransmissionIndicator();
    }
    if (role === "room" && roomMode === "integrated" && payload.type === "subtitle-clear" &&
        Number.isSafeInteger(payload.revision) && payload.revision >= roomTranscriptRevision) {
      roomTranscriptRevision = payload.revision;
      roomTranscript = {final:"",revision:payload.revision};
      projectionEmit("transcript", roomTranscript);
      log("Sottotitoli cancellati dall'Interprete.");
    }
    if (role === "room" && roomMode === "integrated" && payload.type === "transcript" &&
        Number.isSafeInteger(payload.revision) && payload.revision > roomTranscriptRevision &&
        typeof payload.final === "string" && payload.final.length <= 200000) {
      roomTranscriptRevision = payload.revision;
      roomTranscript = {final:payload.final,revision:payload.revision};
      projectionEmit("transcript", roomTranscript);
    }
  });
  data.on("close", () => {
    // Clear the old data connection as well: otherwise the interpreter rejects
    // the next connection and the new chat is permanently disabled.
    if (data !== connection) return;
    log("La controparte si è scollegata. Sessione pronta per un nuovo collegamento.");
    disconnect(false);
  });
  data.on("error", error => { if (data === connection) failure("La chat non è disponibile.", error); });
}
// Route the floor audio to the interpreter’s chosen playback device.
async function chooseAudioSink(deviceId) {
  const audio = $("incomingAudio");
  if (!audio) return;
  if (typeof audio.setSinkId === "function") {
    await audio.setSinkId(deviceId);
  } else if (deviceId) log("WebView2 non permette di scegliere le cuffie: uso l'uscita predefinita.");
}
// Refresh devices after initial permissions, retaining saved selections. Discard
// obsolete asynchronous enumerations when roles or devices change rapidly.
async function refreshDevices(requestPermission = false) {
  const revision = ++deviceRefreshRevision;
  const currentRole = role;
  if (!currentRole) return;
  const select = $("deviceSelect");
  const saved = currentRole === "room" ? preferences.room.inputDeviceId : preferences.interpreter.outputDeviceId;
  const selected = select.value || saved || "";
  try {
    const devices = await listAudioDevices({requestPermission:requestPermission === true, requireInput:currentRole === "room"});
    if (revision !== deviceRefreshRevision || role !== currentRole) return;
    const kind = currentRole === "room" ? "audioinput" : "audiooutput";
    select.replaceChildren(new Option("Predefinito", ""));
    for (const device of devices.filter(d => d.kind === kind && d.deviceId && d.deviceId !== "default"))
      select.add(new Option(device.label || (kind === "audioinput" ? "Ingresso " : "Uscita ") + select.length, device.deviceId));
    if ([...select.options].some(option => option.value === selected)) select.value = selected;
    else if (selected) log("Dispositivo audio salvato non disponibile; uso quello predefinito.");
  } catch (error) {
    if (revision === deviceRefreshRevision) log("Impossibile elencare i dispositivi audio.", error.message, "error");
  }
}
// Acquire the room microphone and refresh the device labels after permission.
async function selectedAudio() {
  await deviceInitialization;
  const deviceId = $("deviceSelect").value;
  const stream = await navigator.mediaDevices.getUserMedia({audio: deviceId ? { deviceId:{exact:deviceId} } : true, video:false});
  log("Audio della sala acquisito.", stream.getAudioTracks()[0]?.label || "Dispositivo predefinito");
  refreshDevices(false);
  return stream;
}
// Release every local media track when the peer session ends.
function stopTracks() {
  localStream?.getTracks().forEach(t => t.stop());
  localStream = null;
}
// Detach all peer references before firing transport close callbacks.
function closeNetwork() {
  // Detach references before closing the connections: close() can invoke event
  // handlers synchronously, and old callbacks must not reset a new session.
  const oldMedia = media;
  const oldData = data;
  const oldPeer = peer;
  media = null;
  data = null;
  peer = null;
  try { oldMedia?.close(); } catch {}
  try { oldData?.close(); } catch {}
  try { oldPeer?.destroy(); } catch {}
}
// Send an explicit end-of-session packet before closing transport.
function notifySessionEnd() {
  if (!data?.open) return;
  try { data.send({type:"session-end"}); }
  catch (error) { log("Impossibile notificare la disconnessione.",error.message,"diagnostic"); }
}
window.addEventListener("sadit:main-closing", notifySessionEnd);

// Return the workspace to an idle state and release capture, transport and timers.
function disconnect(writeLog = true) {
  if (writeLog) notifySessionEnd();
  speech.stop();
  recognitionListening = false;
  remoteRecognitionListening = false;
  remoteSubtitlesSuspended = false;
  clearInterval(transmissionIndicatorTimer);
  transmissionIndicatorTimer = null;
  subtitleTransmissionSuspended = false;
  speech.setPublishing(true);
  updateSubtitleTransmissionButton();
  sessionMode = null;
  roomMode = null;
  roomMediaStarted = false;
  roomPeerId = null;
  roomTranscriptRevision = -1;
  roomTranscript = {final:"",revision:0};
  logInterim("");
  $("integratedSpeechControls").classList.add("hidden");
  $("openVoiceCommands").classList.add("hidden");
  // Stop capture even when the other side disappears unexpectedly.
  closeNetwork();
  if (reserveVideoTimer) clearInterval(reserveVideoTimer);
  reserveVideoTimer = null;
  stopTracks();
  remoteStream = null;
  clearInterval(videoStatsTimer);
  videoStatsTimer = null;
  busy = false;
  projectionEmit("stop");
  try { projectionPC?.close(); } catch {}
  projectionPC = null;
  pendingProjectionICE = [];
  projectionConnected = false;
  projectionSession = null;
  clearTimeout(projectionHandshakeTimer);
  projectionHandshakeTimer = null;
  projectionProbeCount = 0;
  connectionActive(false);
  $("startInterpreter").disabled = false;
  $("startIntegrated").disabled = false;
  $("joinRoom").disabled = false;
  $("startInterpreter").textContent = "Ric. vocale esterno (condividi finestra)";
  $("startIntegrated").textContent = "Riconoscimento voc. integrato";
  $("joinRoom").textContent = "Connettiti";
  $("startInterpreter").classList.remove("is-connected");
  $("startIntegrated").classList.remove("is-connected");
  $("joinRoom").classList.remove("is-connected");
  $("changeSharing").classList.add("hidden");
  $("stopSharing").classList.add("hidden");
  $("pinInput").disabled = false;
  $("pinDisplay").textContent = "—";
  $("copyPIN").disabled = true;
  $("incomingAudio").srcObject = null;
  if (writeLog) log("Sessione terminata.");
  setStatus("Non connesso");
}
// Prioritize the readability of text over smooth animation.
const SHARING_FPS = 15;
const SHARING_BITRATE = 6000000; // bits/s, cap rather than guaranteed rate
// Capture the selected subtitle window with settings suited to readable text.
async function captureTextWindow() {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: { ideal: SHARING_FPS, max: SHARING_FPS } },
    audio: false
  });
  const track = stream.getVideoTracks()[0];
  if (track) {
    track.contentHint = "text";
    try {
      await track.applyConstraints({ frameRate: { ideal: SHARING_FPS, max: SHARING_FPS } });
    } catch (e) {
      log("Impossibile applicare il limite di 15 fps.", e.message);
    }
    log("Cattura ottimizzata per il testo.",
      "Risoluzione: " + (track.getSettings().width || "?") + "×" +
      (track.getSettings().height || "?") + " · fps: " + (track.getSettings().frameRate || "?") +
      " · contentHint: " + track.contentHint);
  }
  return stream;
}
// Request text-friendly video encoding when the browser exposes sender controls.
async function prioritizeTextEncoding(call, label) {
  const pc = call?.peerConnection;
  if (!pc) return;
  const sender = pc.getSenders().find(s => s.track?.kind === "video");
  if (!sender) { log(label + ": nessun sender video da ottimizzare."); return; }
  try {
    const params = sender.getParameters();
    const encodings = params.encodings?.length ? params.encodings : [{}];
    params.encodings = encodings.map(e => ({
      ...e, maxBitrate: SHARING_BITRATE, maxFramerate: SHARING_FPS, scaleResolutionDownBy: 1
    }));
    params.degradationPreference = "maintain-resolution";
    await sender.setParameters(params);
    log(label + ": codifica ottimizzata per testo.",
      "Bitrate massimo: " + SHARING_BITRATE + " bps · " +
      "frame rate: " + SHARING_FPS + " fps · scaling: 1:1");
  } catch (e) {
    log(label + ": parametri di codifica non applicati.", e.message);
  }
}

// Start external recognition by capturing a window and advertising an interpreter PIN.
async function startInterpreter() {
  if (busy) return;
  persistLog("StartSession","interpreter");
  sessionMode = "external";
  $("startIntegrated").disabled = true;
  busy = true;
  $("startInterpreter").disabled = true;
  setStatus("Seleziona la finestra da trasmettere", "waiting");
  try {
    localStream = await captureTextWindow();
    log("Finestra selezionata: cattura video attivata.",
      localStream.getVideoTracks().map(t => t.label + " · " + t.readyState + " · " + JSON.stringify(t.getSettings())).join("; "));
    localStream.getVideoTracks()[0]?.addEventListener("ended", () => { if(!switchingSharing) stopSharing(); });
    const pin = String(crypto.getRandomValues(new Uint32Array(1))[0] % 900000 + 100000);
    peer = makePeer("sadit-" + pin);
    peer.on("connection", incoming => {
      // One room PC per interpreter session.
      if (data) { incoming.close(); return; }
      attachData(incoming);
      setStatus("La sala sta effettuando la connessione", "waiting");
    });
    peer.on("call", incomingCall => {
      log("Chiamata multimediale in arrivo dalla Sala.", "Peer: " + incomingCall.peer);
      if (media) { log("Chiamata duplicata rifiutata."); incomingCall.close(); return; }
      media = incomingCall;
      incomingCall.answer(localStream);
      // PeerJS installs the sender during answer(); some implementations do so asynchronously.
      setTimeout(() => prioritizeTextEncoding(incomingCall, "Interprete"), 400);
      log("Risposta alla chiamata inviata con video.",
        "Tracce video: " + localStream.getVideoTracks().length + " · " +
        localStream.getVideoTracks().map(t => t.readyState + ":" + t.label).join(", "));
      observeMediaConnection(incomingCall, "Interprete");
      incomingCall.on("stream", stream => {
        log("Interprete: flusso audio remoto ricevuto.", "Tracce audio: " + stream.getAudioTracks().length);
        $("incomingAudio").srcObject = stream;
        chooseAudioSink($("deviceSelect").value)
          .catch(error => failure("Non riesco a selezionare l'uscita audio.", error));
        $("incomingAudio").play().catch(e => log("Premi sulla finestra per autorizzare l'ascolto.", e.message));
        log("Audio della sala ricevuto.");
      });
      incomingCall.on("error", e => {
        if (media !== incomingCall) return;
        disconnect(false);
        failure("Il collegamento audio con la Sala si è interrotto.", e);
      });
      incomingCall.on("close", () => {
        if (media !== incomingCall) return;
        disconnect(false);
        log("La Sala si è scollegata: acquisizione video e audio interrotti.");
      });
    });
    peer.on("open", () => {
      log("Interprete registrato su PeerJS, pronto a ricevere chiamate.");
      $("startInterpreter").disabled = false;
      $("startInterpreter").textContent = "Disconnettiti";
      $("startInterpreter").classList.add("is-connected");
      $("pinDisplay").textContent = pin;
      $("copyPIN").disabled = false;
      setStatus("PIN pronto · in attesa della sala (hai comunicato il PIN?)", "waiting");
      log("PIN creato. Comunicalo alla sala.");
    });
  } catch (e) {
    disconnect(false);
    failure("Non riesco ad avviare la condivisione della finestra.", e);
  }
}

// Integrated mode publishes text while still receiving the floor audio from the room.
function startIntegrated() {
  if (busy) return;
  persistLog("StartSession","interpreter");
  if (!speech.supported) {
    failure("Kroko non disponibile.");
    return;
  }
  busy = true;
  sessionMode = "integrated";
  subtitleTransmissionSuspended = false;
  speech.setPublishing(true);
  updateSubtitleTransmissionButton();
  speech.clear();
  $("startInterpreter").disabled = true;
  $("startIntegrated").disabled = true;
  setStatus("Registrazione PIN per sottotitoli testuali", "waiting");
  try {
    const pin = String(crypto.getRandomValues(new Uint32Array(1))[0] % 900000 + 100000);
    peer = makePeer("sadit-" + pin);
    peer.on("connection", incoming => {
      if (data) { incoming.close(); return; }
      attachData(incoming);
    });
    peer.on("call", incoming => {
      if (media) { incoming.close(); return; }
      media = incoming;
      // An audio-only offer is sufficient: no outgoing media from the interpreter.
      incoming.answer();
      observeMediaConnection(incoming, "Interprete (audio Sala)");
      incoming.on("stream", stream => {
        if (media !== incoming) return;
        $("incomingAudio").srcObject = stream;
        chooseAudioSink($("deviceSelect").value)
          .catch(error => failure("Non riesco a selezionare l'uscita audio.", error));
        $("incomingAudio").play().catch(error =>
          log("Premi sulla finestra per autorizzare l'ascolto.", error.message));
        log("Audio della sala ricevuto.");
      });
      incoming.on("error", error => {
        if (media !== incoming) return;
        disconnect(false);
        failure("Il collegamento audio con la Sala si è interrotto.", error);
      });
      incoming.on("close", () => {
        if (media !== incoming) return;
        disconnect(false);
        log("La Sala si è scollegata: audio interrotto.");
      });
    });
    peer.on("open", () => {
      $("startIntegrated").disabled = false;
      $("startIntegrated").textContent = "Disconnettiti";
      $("startIntegrated").classList.add("is-connected");
      $("pinDisplay").textContent = pin;
      $("copyPIN").disabled = false;
      $("integratedSpeechControls").classList.remove("hidden");
      $("openVoiceCommands").classList.remove("hidden");
      setStatus("PIN pronto · riconoscimento integrato", "waiting");
      log("PIN creato per il riconoscimento integrato.");
    });
  } catch (error) {
    disconnect(false);
    failure("Impossibile avviare il riconoscimento integrato.", error);
  }
}
// Reserve a video m-line in the Room's PeerJS offer. Without it, an
// audio-only offer cannot negotiate the interpreter's video in the answer.
// This tiny silent synthetic video is never shown or sent to the interpreter UI.
function reserveIncomingVideoChannel(stream) {
  const canvas = document.createElement("canvas");
  canvas.width = 16;
  canvas.height = 16;
  const ctx = canvas.getContext("2d");
  let frame = 0;
  const paint = () => {
    ctx.fillStyle = frame++ % 2 ? "#151d27" : "#16202a";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  };
  paint();
  const reserve = canvas.captureStream(1);
  const videoTrack = reserve.getVideoTracks()[0];
  if (!videoTrack) throw new Error("Impossibile creare il canale video WebRTC della Sala.");
  stream.addTrack(videoTrack);
  reserveVideoTimer = setInterval(paint, 1000);
  log("Sala: canale video riservato nell'offerta WebRTC.",
    "Audio: " + stream.getAudioTracks().length + " · Video sintetico: " +
    stream.getVideoTracks().length + " · " + videoTrack.readyState);
}

// Connect the room to the interpreter’s six-digit PIN and negotiate the mode.
async function joinRoom() {
  if (busy) return;
  const pin = $("pinInput").value.trim();
  if (!/^\d{6}$/.test(pin)) { failure("Inserisci il PIN di sei cifre dell'interprete."); return; }
  persistLog("StartSession","room");
  busy = true;
  $("joinRoom").disabled = true;
  setStatus("Collegamento con l'interprete", "waiting");
  try {
    peer = makePeer();
    peer.on("open", () => {
      $("joinRoom").disabled = false;
      $("joinRoom").textContent = "Disconnettiti";
      $("joinRoom").classList.add("is-connected");
      roomPeerId = "sadit-" + pin;
      log("Sala: collegamento dati in corso.", roomPeerId);
      attachData(peer.connect(roomPeerId, {reliable:true}));
    });
  } catch (error) {
    disconnect(false);
    failure("Non riesco a connettere la sala.", error);
  }
}

// Always send room audio; reserve a video m-line only for external mode.
async function startRoomMedia() {
  if (role !== "room" || !["external", "integrated"].includes(roomMode) || roomMediaStarted) return;
  roomMediaStarted = true;
  const activePeer = peer;
  const id = roomPeerId;
  const stream = await selectedAudio();
  if (peer !== activePeer || !["external", "integrated"].includes(roomMode)) {
    stream.getTracks().forEach(track => track.stop());
    return;
  }
  localStream = stream;
  if (roomMode === "external") reserveIncomingVideoChannel(localStream);
  log("Sala: invio offerta multimediale all'Interprete.",
    "Audio: " + localStream.getAudioTracks().length + " · Video: " + localStream.getVideoTracks().length);
  media = peer.call(id, localStream);
  if (!media) throw new Error("Non riesco a iniziare lo scambio multimediale.");
  observeMediaConnection(media, "Sala");
  const currentMedia = media;
  currentMedia.on("stream", stream => {
    if (media !== currentMedia) return;
    remoteStream = stream;
    const videoTracks = stream.getVideoTracks();
    const audioTracks = stream.getAudioTracks();
    log("WebRTC: flusso remoto ricevuto.", "Video: " + videoTracks.length + " · Audio: " + audioTracks.length);
    for (const track of videoTracks) {
      log("Traccia video remota.", "ID: " + track.id + " · Stato: " + track.readyState);
      track.onunmute = () => log("Traccia video: arrivano dati.");
      track.onmute = () => log("Traccia video: dati sospesi.");
      track.onended = () => log("Traccia video: terminata.");
    }
    clearInterval(videoStatsTimer);
    videoStatsTimer = setInterval(() => reportVideoStats(), 5000);
    startProjection().catch(error => failure("Non riesco ad aprire la proiezione.",error));
  });
  currentMedia.on("error", error => {
    if (media === currentMedia) failure("Non riesco a ricevere il video dell'interprete.",error);
  });
  currentMedia.on("close", () => {
    if (media !== currentMedia) return;
    disconnect(false);
    log("L'Interprete ha interrotto la connessione.");
  });
}
// Relay the room's video to the independent projection through local WebRTC.
async function startProjection() {
  // Revealing the same page preserves both the WebRTC connection and its crop.
  await projectionWindow.show();
}
// Retry the local readiness handshake until the existing projection page responds.
function probeProjection() {
  if (!remoteStream || projectionConnected) return;
  projectionProbeCount++;
  if (projectionProbeCount === 1 || projectionProbeCount % 5 === 0)
    log("Proiezione: attendo risposta dalla seconda finestra.", "Tentativo " + projectionProbeCount);
  projectionEmit("probe");
  clearTimeout(projectionHandshakeTimer);
  projectionHandshakeTimer = setTimeout(probeProjection, 800);
}

// Inspect both ends, even if PeerJS never emits a remote 'stream' event.
function observeMediaConnection(call, side) {
  log(side + ": chiamata PeerJS creata.", "peer=" + call.peer + " · open=" + call.open);
  let checks = 0;
  let inspectedSDP = false;
  const timer = setInterval(async () => {
    if (media !== call || checks++ >= 8) { clearInterval(timer); return; }
    const pc = call.peerConnection;
    if (!pc) {
      log(side + ": RTCPeerConnection non ancora disponibile.", "Controllo " + checks);
      return;
    }
    if (!inspectedSDP && pc.localDescription) {
      inspectedSDP = true;
      const localSDP = pc.localDescription.sdp || "";
      const remoteSDP = pc.remoteDescription?.sdp || "";
      const summary = sdp => (["audio", "video"].map(kind => {
        const block = sdp.split(/(?=^m=)/m).find(section => section.startsWith("m=" + kind + " "));
        if (!block) return kind + ": assente";
        const direction = block.match(/^a=(sendrecv|sendonly|recvonly|inactive)$/m)?.[1] || "non specificata";
        return kind + ": " + direction;
      }).join(", "));
      log(side + ": sezioni SDP negoziate.",
        "Locale: [" + summary(localSDP) + "] · Remoto: [" + summary(remoteSDP) + "]");
    }
    const incoming = pc.getReceivers().map(r => r.track.kind + ":" + r.track.readyState + ":muted=" + r.track.muted);
    const outgoing = pc.getSenders().map(s => s.track ? s.track.kind + ":" + s.track.readyState : "nessuna traccia");
    log(side + ": diagnostica della chiamata.", 
      "ICE=" + pc.iceConnectionState + " · Connessione=" + pc.connectionState +
      " · Signaling=" + pc.signalingState +
      " · RX=[" + incoming.join(", ") + "]" +
      " · TX=[" + outgoing.join(", ") + "]");

  }, 2500);
  call.on("error", error => {
    if (media === call) log(side + ": errore chiamata multimediale.", error.message, "error");
    clearInterval(timer);
  });
  call.on("close", () => clearInterval(timer));
}

// Periodic diagnostics: bytes and decoded frames from the remote PeerJS call.
async function reportVideoStats() {
  if (role !== "room" || !media?.peerConnection) return;
  try {
    const stats = await media.peerConnection.getStats();
    const video = [...stats.values()].filter(s => s.type === "inbound-rtp" && (s.kind === "video" || s.mediaType === "video"));
    if (!video.length) {
      log("Diagnostica video: nessuna statistica RTP video.", "Canale multimediale: " + media.peerConnection.connectionState);
      return;
    }
    const s = video[0];
    log("Diagnostica video remoto.", "Byte: " + (s.bytesReceived ?? "?") +
      " · Frame decodificati: " + (s.framesDecoded ?? "?") +
      " · Frame ricevuti: " + (s.framesReceived ?? "?") +
      " · Risoluzione ricevuta: " + (s.frameWidth ?? "?") + "×" + (s.frameHeight ?? "?"));
  } catch(e) { log("Non riesco a leggere le statistiche video.", e.message, "error"); }
}

// Send nonempty chat text over the established reliable data channel.
function sendChat(event) {
  event.preventDefault();
  const text = $("chatText").value.trim();
  if (!text || !data?.open) return;
  data.send({type:"chat",text});
  addMessage(text, true);
  $("chatText").value = "";
}
// Relay the received video to an independent Wails window using local WebRTC.
// Only signaling goes through the Wails event bus; frames stay on WebRTC.
function sendProjectionOffer() {
  if (!remoteStream || role !== "room" || projectionConnected) return;
  log("Proiezione: seconda finestra pronta, preparo collegamento video locale.");
  const tracks = remoteStream.getVideoTracks().filter(track => track.readyState === "live");
  if (!tracks.length) {
    failure("L'interprete è collegato ma non sta inviando un video.");
    return;
  }
  clearTimeout(projectionHandshakeTimer);
  projectionHandshakeTimer = null;
  projectionConnected = true;
  try { projectionPC?.close(); } catch {}
  pendingProjectionICE = [];
  projectionSession = String(Date.now()) + "-" + Math.random().toString(36).slice(2);
  log("Proiezione: nuovo collegamento WebRTC locale.", projectionSession);
  const session = projectionSession;
  const pc = new RTCPeerConnection({iceServers:[]});
  projectionPC = pc;
  for (const track of tracks) pc.addTrack(track, remoteStream);
  prioritizeTextEncoding({peerConnection:pc}, "Proiezione locale");
  pc.oniceconnectionstatechange = () => {
    if (projectionPC === pc) log("Proiezione: ICE locale " + pc.iceConnectionState);
  };
  pc.onsignalingstatechange = () => {
    if (projectionPC === pc) log("Proiezione: signaling " + pc.signalingState);
  };
  pc.onconnectionstatechange = () => {
    if (projectionPC !== pc) return;
    log("Proiezione: connessione locale " + pc.connectionState);
    if (pc.connectionState === "connected") log("Video collegato alla finestra di proiezione.");
    if (pc.connectionState === "failed") {
      projectionConnected = false;
      failure("Il video non raggiunge la finestra di proiezione.",
        new Error("ICE locale: failed"));
    }
  };
  pc.onicecandidate = event => {
    if (event.candidate) projectionEmit("candidate-to-projection",
      {session, candidate:event.candidate.toJSON()});
  };
  pc.createOffer()
    .then(offer => pc.setLocalDescription(offer))
    .then(() => {
      log("Proiezione: offerta locale inviata.", "SDP: " + (pc.localDescription?.sdp?.length || 0) + " caratteri");
      return projectionEmit("offer",{session, sdp:pc.localDescription});
    })
    .catch(error => {
      projectionConnected = false;
      failure("Impossibile avviare la proiezione locale.", error);
    });
}

Events.On("sadit:projection:ready", () => {
  if (role === "room" && roomMode === "integrated") {
    projectionEmit("text-mode",{mode:"integrated"});
    projectionEmit("transcript",roomTranscript);
    return;
  }
  log("Proiezione: ricevuto READY dalla seconda finestra.");
  if (role === "room" && remoteStream && !projectionConnected) sendProjectionOffer();
});
Events.On("sadit:projection:answer", async event => {
  const msg = event.data || {};
  if (!projectionPC || !projectionSession || msg.session !== projectionSession) return;
  try {
    await projectionPC.setRemoteDescription(msg.sdp);
    const waiting = pendingProjectionICE.splice(0);
    for (const candidate of waiting) await projectionPC.addIceCandidate(candidate);
    log("Proiezione: risposta SDP applicata dalla seconda finestra.");
  } catch (error) { failure("Errore durante il collegamento video locale.", error); }
});
Events.On("sadit:projection:candidate-to-room", async event => {
  const msg = event.data || {};
  if (!projectionPC || !projectionSession || msg.session !== projectionSession) return;
  try {
    if (projectionPC.remoteDescription) await projectionPC.addIceCandidate(msg.candidate);
    else pendingProjectionICE.push(msg.candidate);
  } catch (error) { log("Candidato ICE locale non valido.", error.message, "error"); }
});
Events.On("sadit:projection:debug", event => {
  const msg = event.data || {};
  log("Finestra di proiezione: " + (msg.message || "evento"), msg.details || "");
});
Events.On("sadit:projection:status", event => {
  const msg = event.data || {};
  if (msg.session !== projectionSession) return;
  if (msg.status === "track") log("La finestra di proiezione ha ricevuto la traccia video.");
  else if (msg.status === "connected") log("Proiezione attiva.");
  else failure("La connessione della finestra di proiezione si è interrotta.",
    new Error(String(msg.status)));
});
Events.On("sadit:projection:error", event => {
  const msg = event.data || {};
  if (msg.session === projectionSession)
    failure("Errore nella finestra di proiezione.", new Error(msg.message || "Errore sconosciuto"));
});
const speech = initKrokoSpeech({
  button: $("speechTestToggle"),
  log,
  getCommands: () => voiceCommands.get(),
  onListeningChange: running => {
    recognitionListening = running;
    sendSubtitleState();
    updateSubtitleTransmissionButton();
  },
  onTranscript: payload => {
    if (!subtitleTransmissionSuspended) sendSubtitlePacket(payload);
  },
  onPreview: snapshot => { void interpreterPreview.update(snapshot); },
  onClear: revision => {
    sendSubtitlePacket({type:"subtitle-clear",revision});
    log("Sottotitoli cancellati.");
  },
  onPublishingChange: publishing => {
    subtitleTransmissionSuspended = !publishing;
    updateSubtitleTransmissionButton();
    sendSubtitleState();
    if (recognitionListening) log(publishing ? "Invio sottotitoli ripreso." : "Invio sottotitoli sospeso; riconoscimento ancora attivo.");
  },
  onInterim: logInterim,
});
// Do not block role and Setup handlers on a native service invocation.
// A stale or unresolved bridge response must not leave the whole UI inert.
void initVoiceCommands({
  log,
  getEditorTab: () => preferences.interpreter?.voiceEditorTab,
  saveEditorTab: value => savePrefs({interpreter:{voiceEditorTab:value}}),
}).then(commands => { voiceCommands = commands; })
  .catch(error => failure("Non riesco a caricare i comandi vocali.", error));
$("chooseInterpreter").onclick = () => newRole("interpreter");
$("chooseRoom").onclick = () => newRole("room");
$("changeRole").onclick = () => {
  if (!window.confirm("Cambiare ruolo? La sessione corrente e gli eventuali flussi audio e video verranno interrotti.")) return;
  disconnect(false);
  void interpreterPreview.hide();
  role = null;
  $("workspace").classList.add("hidden");
  $("roleScreen").classList.remove("hidden");
  $("changeRole").classList.add("hidden");
  $("roleTitle").textContent = "Sottotitolazione attiva";
  $("statusText").textContent = "Seleziona un ruolo per iniziare.";
};

// Stop only the video: keep the session, chat and incoming audio alive.
function stopSharing() {
  if (role !== "interpreter" || sessionMode !== "external") return;
  const track = localStream?.getVideoTracks()[0];
  if (!track || track.readyState === "ended") return;
  switchingSharing = true;
  track.stop();
  switchingSharing = false;
  log("Condivisione interrotta. Puoi selezionare un'altra finestra.");
  setStatus("Condivisione sospesa", "waiting");
  updateTransmissionIndicator();
}

// Switch the shared window in the existing PeerJS call without renegotiation.
async function changeSharing() {
  if (role !== "interpreter" || sessionMode !== "external" || !media?.peerConnection) {
    log("Per cambiare finestra, attendi prima la connessione della Sala.");
    return;
  }
  let next = null;
  try {
    switchingSharing = true;
    next = await captureTextWindow();
    const track = next.getVideoTracks()[0];
    const sender = media.peerConnection.getSenders().find(item=>item.track?.kind==="video");
    if (!sender) throw new Error("Il collegamento non contiene una traccia video sostituibile.");
    await sender.replaceTrack(track);
    prioritizeTextEncoding(media, "Interprete");
    localStream?.getTracks().forEach(old => old.stop());
    localStream = next;
    track.addEventListener("ended", () => { if (!switchingSharing) stopSharing(); });
    setStatus("Nuova condivisione attiva", "connected");
    updateTransmissionIndicator();
    log("Finestra condivisa modificata.");
  } catch(e) {
    next?.getTracks().forEach(track=>track.stop());
    failure("Non riesco a cambiare la finestra condivisa.",e);
  } finally {
    switchingSharing = false;
  }
}

// Let an explicit session-button action end all current media streams.
function confirmDisconnect() {
  if (window.confirm("Disconnettere LS.DIT e interrompere i flussi audio e video?")) disconnect();
}
$("startInterpreter").onclick = () => busy && peer ? confirmDisconnect() : startInterpreter();
$("startIntegrated").onclick = () => busy && peer ? confirmDisconnect() : startIntegrated();
$("clearSubtitles").onclick = () => {
  if (role !== "interpreter" || sessionMode !== "integrated") return;
  speech.clear();
};
$("suspendSubtitles").onclick = () => {
  if (role !== "interpreter" || sessionMode !== "integrated" || !recognitionListening) return;
  speech.setPublishing(subtitleTransmissionSuspended);
};
updateSubtitleTransmissionButton();
$("joinRoom").onclick = () => busy && peer ? confirmDisconnect() : joinRoom();
$("changeSharing").onclick = changeSharing;
$("stopSharing").onclick = stopSharing;
// The primary connection buttons handle confirmed disconnection.
$("refreshDevice").onclick = () => refreshDevices(true);
$("clearLog").onclick = sessionLog.clear;
$("copyLog").onclick = async () => {
  const content = sessionLog.text();
  if (!content) return;
  try {
    if (!navigator.clipboard?.writeText) throw new Error("Clipboard API unavailable");
    await navigator.clipboard.writeText(content);
    $("copyLog").textContent = "Copiato";
  } catch (error) {
    const field = document.createElement("textarea");
    field.value = content;
    field.style.cssText = "position:fixed;left:-9999px;top:0";
    document.body.append(field);
    field.select();
    const copied = document.execCommand("copy");
    field.remove();
    if (copied) $("copyLog").textContent = "Copiato";
    else log("Non riesco a copiare il log.", error.message, "error");
  }
  setTimeout(() => { $("copyLog").textContent = "Copia"; }, 1500);
};
$("chatForm").onsubmit = sendChat;
$("copyPIN").onclick = async () => {
  try { await navigator.clipboard.writeText($("pinDisplay").textContent); }
  catch { log("Non riesco a copiare il PIN: selezionalo manualmente."); }
};
$("pinInput").addEventListener("input", e => e.target.value = e.target.value.replace(/\D/g,"").slice(0,6));
// Allow changing the room microphone without disconnecting the interpreter.
async function chooseRoomInput(deviceId) {
  if (role !== "room" || !media?.peerConnection || !localStream) return;
  const activeMedia = media;
  const activeStream = localStream;
  const sender = activeMedia.peerConnection.getSenders().find(s => s.track?.kind === "audio");
  if (!sender) throw new Error("Non è disponibile un canale audio attivo.");
  const track = await replaceMicrophoneTrack({
    stream:activeStream, sender, deviceId,
    isCurrent:() => media === activeMedia && localStream === activeStream
  });
  if (track) log("Ingresso audio della Sala modificato.", track.label || "Predefinito");
}
$("deviceSelect").onchange = async () => {
  const select = $("deviceSelect");
  const id = select.value;
  const previous = role === "room" ? (preferences.room.inputDeviceId || "") : (preferences.interpreter.outputDeviceId || "");
  select.disabled = true;
  try {
    if (role === "room") await chooseRoomInput(id);
    else if (role === "interpreter") await chooseAudioSink(id);
    await savePrefs(role === "room" ? {room:{inputDeviceId:id}} : {interpreter:{outputDeviceId:id}});
  } catch(e) {
    select.value = previous;
    failure("Non riesco a cambiare il dispositivo audio.", e);
  } finally { select.disabled = false; }
};
navigator.mediaDevices?.addEventListener?.("devicechange", () => { void refreshDevices(false); });
// Audio element is not visible, but must exist for WebRTC playback.
const audio = document.createElement("audio");
audio.id = "incomingAudio";
audio.autoplay = true;
document.body.append(audio);
try {
  const config = await initSettings({
    getRole: () => role,
    setSignaling: cfg => { signaling=cfg; },
    setPreferences: prefs => {
      preferences = prefs;
      speech.setMicrophoneId(prefs.interpreter.microphoneId || "");
      projectionWindow.applyPreference(prefs).catch(e => failure("Non riesco ad applicare le preferenze della proiezione.", e));
    },
    chooseDevice: async id => {
      if (role === "room") await chooseRoomInput(id);
      else if (role === "interpreter") await chooseAudioSink(id);
      $("deviceSelect").value = id;
    },
    setInterpreterMicrophone: id => speech.setMicrophoneId(id),
    isKrokoActive: () => speech.active,
    refreshDevices,
    log,
  });
  window.__lsditSettingsReady = true;
  savePrefs = async partial => {
    await config.savePrefs(partial);
    if (partial.common) Object.assign(preferences.common,partial.common);
    if (partial.room) Object.assign(preferences.room,partial.room);
    if (partial.interpreter) Object.assign(preferences.interpreter,partial.interpreter);
  };
} catch(e) {
  window.__lsditReportStartup?.(e);
  failure("Non riesco a leggere le impostazioni.",e);
}
