// Editable connection and per-PC preferences for LS.DIT.
import { Call } from "/wails/runtime.js";

const $ = (id) => document.getElementById(id);
const invoke = (method, value) =>
  value === undefined ? Call.ByName("main.ConfigService." + method) : Call.ByName("main.ConfigService." + method, value);

let signaling;
let preferences;
let kroko;
let app;

function addICE(item = {}) {
  const row = document.createElement("div");
  row.className = "ice-row";
  for (const [name, label, type] of [
    ["urls", "stun: oppure turn:", "text"],
    ["username", "Username TURN", "text"],
    ["credential", "Password TURN", "password"],
  ]) {
    const input = document.createElement("input");
    input.className = name === "urls" ? "ice-url" : "";
    input.type = type;
    input.autocomplete = "off";
    input.placeholder = label;
    input.setAttribute("aria-label", label);
    input.value = item[name] || "";
    input.dataset.field = name;
    row.append(input);
  }
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "ice-remove";
  remove.title = "Rimuovi server ICE";
  remove.setAttribute("aria-label", "Rimuovi server ICE");
  remove.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v6m4-6v6"/></svg>';
  remove.onclick = () => row.remove();
  row.append(remove);
  $("iceRows").append(row);
}

function selectedICE() {
  return [...$("iceRows").children].map(row => {
    const result = {};
    row.querySelectorAll("input").forEach(input => result[input.dataset.field] = input.value.trim());
    return result;
  });
}

async function savePrefs(partial) {
  preferences = {
    ...preferences,
    common:{...preferences.common,...partial.common},
    interpreter:{...preferences.interpreter,...partial.interpreter},
    room:{...preferences.room,...partial.room}
  };
  await invoke("SavePreferences", preferences);
}

async function showSettings() {
  $("peerHost").value = signaling.host;
  $("peerPort").value = signaling.port;
  $("peerPath").value = signaling.path;
  $("peerSecure").checked = signaling.secure;
  $("iceRows").replaceChildren();
  for (const server of signaling.iceServers || []) addICE(server);
  await updateDeviceOptions();
  $("settingsModelsFieldset").hidden = app.getRole() !== "interpreter";
  $("settingsKrokoModel").value = kroko.model || "64";
  $("settingsProKey").value = "";
  updateProKeyVisibility();
  $("settingsError").textContent = "";
  $("settingsDialog").showModal();
}

function updateProKeyVisibility() {
  const visible = $("settingsKrokoModel").value === "pro32";
  $("settingsProKeyRow").hidden = !visible;
}

function microphoneIcon() {
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4m-4 0h8"/></svg>';
}

function headphonesIcon() {
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 14v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="13" width="4" height="8" rx="2"/><rect x="17" y="13" width="4" height="8" rx="2"/></svg>';
}

async function updateDeviceOptions() {
  const interpreter = app.getRole() === "interpreter";
  $("settingsAudioLegend").textContent = interpreter ? "Dispositivi audio" : "Dispositivo audio";
  $("settingsDeviceLabel").innerHTML = interpreter ? headphonesIcon() + "Cuffie" : "Dispositivo preferito";
  const select = $("settingsDevice");
  const current = interpreter ? preferences.interpreter.outputDeviceId : preferences.room.inputDeviceId;
  select.replaceChildren(...[...$("deviceSelect").options].map(o => new Option(o.textContent, o.value)));
  select.value = [...select.options].some(o=>o.value===current) ? current : "";
  // The interpreter has two independent devices: floor playback and Kroko capture.
  const microphoneRow = $("settingsMicrophoneRow");
  microphoneRow.hidden = !interpreter;
  $("settingsMicrophoneLabel").innerHTML = microphoneIcon() + "Microfono";
  if (interpreter) {
    const microphone = $("settingsMicrophone");
    const selected = microphone.value || preferences.interpreter.microphoneId || "";
    let inputs = await navigator.mediaDevices.enumerateDevices();
    if (inputs.filter(d=>d.kind==="audioinput"&&d.deviceId&&d.deviceId!=="default").length === 0) {
      try {
        const permission = await navigator.mediaDevices.getUserMedia({audio:true,video:false});
        permission.getTracks().forEach(t=>t.stop());
        inputs = await navigator.mediaDevices.enumerateDevices();
      } catch { /* Device names may remain unavailable until the user grants access. */ }
    }
    microphone.replaceChildren(new Option("Predefinito", ""));
    for (const device of inputs.filter(d=>d.kind==="audioinput"&&d.deviceId&&d.deviceId!=="default"))
      microphone.add(new Option(device.label || "Microfono " + microphone.length, device.deviceId));
    if ([...microphone.options].some(option=>option.value===selected)) microphone.value=selected;
  }
}

async function saveDialog(event) {
  event.preventDefault();
  try {
    const next = {
      host: $("peerHost").value.trim(),
      port: Number($("peerPort").value),
      path: $("peerPath").value.trim(),
      secure: $("peerSecure").checked,
      iceServers: selectedICE(),
    };
    await invoke("SaveSignaling", next);
    signaling = next;
    app.setSignaling(signaling);
    const chosenDevice = $("settingsDevice").value;
    const oldMicrophone = preferences.interpreter.microphoneId || "";
    const chosenMicrophone = $("settingsMicrophone").value;
    const previousModel = kroko.model || "64";
    const chosenModel = $("settingsKrokoModel").value;
    if (app.getRole() === "interpreter" && $("settingsProKey").value.trim())
      await invoke("SaveProKey", $("settingsProKey").value.trim());
    if (app.getRole() === "interpreter" && chosenModel !== kroko.model) {
      await invoke("SaveKroko", {...kroko,model:chosenModel});
      kroko.model=chosenModel;
    }
    await savePrefs(app.getRole() === "room"
      ? {room:{inputDeviceId:chosenDevice}}
      : {interpreter:{outputDeviceId:chosenDevice,microphoneId:chosenMicrophone}});
    if (app.getRole() === "interpreter") await app.setInterpreterMicrophone(chosenMicrophone);
    app.chooseDevice(chosenDevice);
    if (app.getRole() === "interpreter" && previousModel !== chosenModel && app.isKrokoActive() && oldMicrophone === chosenMicrophone)
      app.log("Per usare il modello che hai selezionato devi interrompere e riavviare il riconoscimento");
    $("settingsDialog").close();
    app.log("Impostazioni salvate. Le impostazioni di rete valgono dalla prossima connessione.");
  } catch (err) {
    $("settingsError").textContent = "Non riesco a salvare le impostazioni: " + String(err.message || err);
  }
}

export async function initSettings(interfaceAPI) {
  app = interfaceAPI;
  signaling = await invoke("LoadSignaling");
  preferences = await invoke("LoadPreferences");
  kroko = await invoke("LoadKroko");
  app.setSignaling(signaling);
  app.setPreferences(preferences);
  $("openSettings").addEventListener("click", showSettings);
  $("cancelSettings").addEventListener("click", () => $("settingsDialog").close());
  $("closeSettings").addEventListener("click", () => $("settingsDialog").close());
  $("addICE").addEventListener("click", () => {
    addICE();
    const rows = $("iceRows");
    rows.scrollTop = rows.scrollHeight;
    rows.lastElementChild.querySelector("input").focus();
  });
  $("settingsRefreshDevices").addEventListener("click", async () => { await app.refreshDevices(); await updateDeviceOptions(); });
  $("settingsKrokoModel").addEventListener("change",updateProKeyVisibility);
  $("settingsForm").addEventListener("submit", saveDialog);
  return { savePrefs, getPreferences: () => preferences };
}
