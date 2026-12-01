// Editable connection and per-PC preferences for LS.DIT.
import { callService } from "./backend.js";
import { listAudioDevices } from "./audio-devices.js";

const $ = (id) => document.getElementById(id);
const invoke = (method, ...args) => callService("ConfigService", method, ...args);

let signaling;
let preferences;
let kroko;
let app;
let preferenceWrites = Promise.resolve();
let savingSettings = false;

// Create one editable STUN/TURN row; credentials remain local to the config.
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

// Read the ordered ICE rows for backend validation.
function selectedICE() {
  return [...$("iceRows").children].map(row => {
    const result = {};
    row.querySelectorAll("input").forEach(input => result[input.dataset.field] = input.value.trim());
    return result;
  });
}

// Merge against the latest committed values and serialize native writes. Failed
// saves leave the shared preference object unchanged for the main window.
function savePrefs(partial) {
  const task = preferenceWrites.catch(() => {}).then(async () => {
    const next = {
      ...preferences,
      common:{...preferences.common,...partial.common},
      interpreter:{...preferences.interpreter,...partial.interpreter},
      room:{...preferences.room,...partial.room}
    };
    await invoke("SavePreferences", next);
    Object.assign(preferences, next);
  });
  preferenceWrites = task;
  return task;
}

// Populate the dialog from saved values and the current application role.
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

// Only licensed models need a key; an empty field preserves the stored key.
function updateProKeyVisibility() {
  const visible = $("settingsKrokoModel").value === "pro32";
  $("settingsProKeyRow").hidden = !visible;
}

// Inline icons keep the device labels independent of external image requests.
function microphoneIcon() {
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4m-4 0h8"/></svg>';
}

// Match the output-device label to the microphone icon's visual size.
function headphonesIcon() {
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 14v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="13" width="4" height="8" rx="2"/><rect x="17" y="13" width="4" height="8" rx="2"/></svg>';
}

// Refresh playback/capture choices while preserving still available devices.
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
    const selected = preferences.interpreter.microphoneId || "";
    const inputs = await listAudioDevices({requestPermission:true, requireInput:true});
    microphone.replaceChildren(new Option("Predefinito", ""));
    for (const device of inputs.filter(d=>d.kind==="audioinput"&&d.deviceId&&d.deviceId!=="default"))
      microphone.add(new Option(device.label || "Microfono " + microphone.length, device.deviceId));
    if ([...microphone.options].some(option=>option.value===selected)) microphone.value=selected;
  }
}

// Persist dialog values and apply device changes to the current session.
async function saveDialog(event) {
  event.preventDefault();
  if (savingSettings) return;
  savingSettings = true;
  $("settingsError").textContent = "";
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
    const role = app.getRole();
    const chosenDevice = $("settingsDevice").value;
    const previousDevice = (role === "room" ? preferences.room.inputDeviceId : preferences.interpreter.outputDeviceId) || "";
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
    // Apply first so an unavailable device never becomes the saved selection.
    // If persistence fails, restore successfully applied devices in reverse order.
    const restoreAudio = [];
    try {
      if (chosenDevice !== previousDevice) {
        await app.chooseDevice(chosenDevice);
        restoreAudio.push(() => app.chooseDevice(previousDevice));
      }
      if (role === "interpreter" && chosenMicrophone !== oldMicrophone) {
        await app.setInterpreterMicrophone(chosenMicrophone);
        restoreAudio.push(() => app.setInterpreterMicrophone(oldMicrophone));
      }
      await savePrefs(role === "room"
        ? {room:{inputDeviceId:chosenDevice}}
        : {interpreter:{outputDeviceId:chosenDevice,microphoneId:chosenMicrophone}});
    } catch (error) {
      const restoreErrors = [];
      for (const restore of restoreAudio.reverse()) {
        try { await restore(); } catch (failure) { restoreErrors.push(String(failure.message || failure)); }
      }
      if (restoreErrors.length) throw new Error(String(error.message || error) +
        "; ripristino dei dispositivi audio non riuscito: " + restoreErrors.join("; "));
      throw error;
    }
    if (app.getRole() === "interpreter" && previousModel !== chosenModel && app.isKrokoActive() && oldMicrophone === chosenMicrophone)
      app.log("Per usare il modello che hai selezionato devi interrompere e riavviare il riconoscimento");
    $("settingsDialog").close();
    app.log("Impostazioni salvate. Le impostazioni di rete valgono dalla prossima connessione.");
  } catch (err) {
    $("settingsError").textContent = "Non riesco a salvare le impostazioni: " + String(err.message || err);
  } finally { savingSettings = false; }
}

// Load portable settings before registering dialog actions.
export async function initSettings(interfaceAPI) {
  app = interfaceAPI;
  preferenceWrites = Promise.resolve();
  savingSettings = false;
  $("openSettings").addEventListener("click", () => {
    if (!signaling || !preferences || !kroko) {
      $("settingsError").textContent = "Impostazioni non ancora disponibili. Verificare debug/js-errors.log.";
      $("settingsDialog").showModal();
      return;
    }
    void showSettings().catch(error => {
      $("settingsError").textContent = "Impossibile elencare i dispositivi: " + String(error.message || error);
      $("settingsDialog").showModal();
    });
  });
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
  // Register UI actions before waiting on native calls. This ensures Setup
  // can report a startup failure instead of appearing completely unresponsive.
  signaling = await invoke("LoadSignaling");
  preferences = await invoke("LoadPreferences");
  kroko = await invoke("LoadKroko");
  app.setSignaling(signaling);
  app.setPreferences(preferences);
  return { savePrefs, getPreferences: () => preferences };
}
