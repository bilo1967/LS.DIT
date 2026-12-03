// Editor for the standalone, portable voice-commands.json dictionary.
import { callService } from "./backend.js";
import { normalizeVoiceCommands, displayReplacement, parseReplacement } from "./voice-format.js";
import { initHotWords } from "./hotwords-editor.js";

const $ = id => document.getElementById(id);
const invoke = (method, ...args) => callService("VoiceCommandsService", method, ...args);

// Load and edit the portable command dictionary; publish changes only after saving.
export async function initVoiceCommands({ log, getEditorTab = () => "voiceCommands", saveEditorTab = async () => {} }) {
  let commands = normalizeVoiceCommands(await invoke("Load"));
  const dialog = $("voiceCommandsDialog");
  const rows = $("voiceCommandsRows");
  const saveButton = $("saveVoiceCommands");
  const hotwords = initHotWords({ dialog });
  let opening = 0;
  let saving = false;
  let lastTab;

  // Remember the visible tab independently of saving or cancelling the drafts.
  function selectTab(selected, remember = true) {
    selected = selected === "hotWords" ? "hotWords" : "voiceCommands";
    const changed = selected !== lastTab;
    lastTab = selected;
    for (const name of ["voiceCommands", "hotWords"]) {
      const active = name === selected;
      $(name + "Tab").setAttribute("aria-selected", String(active));
      $(name + "Tab").tabIndex = active ? 0 : -1;
      $(name + "Panel").hidden = !active;
    }
    if (selected === "hotWords") hotwords.show();
    if (remember && changed) void saveEditorTab(selected).catch(error =>
      log("Non riesco a memorizzare la scheda dell'editor.", String(error.message || error), "error"));
  }
  for (const name of ["voiceCommands", "hotWords"]) {
    $(name + "Tab").onclick = () => selectTab(name);
    $(name + "Tab").onkeydown = event => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const selected = event.key === "Home" ? "voiceCommands" : event.key === "End" ? "hotWords"
        : name === "voiceCommands" ? "hotWords" : "voiceCommands";
      selectTab(selected);
      $(selected + "Tab").focus();
    };
  }

  function addRow(item = {t: "", r: ""}) {
    const row = document.createElement("div");
    row.className = "voice-row";
    const trigger = document.createElement("input");
    trigger.type = "text";
    trigger.value = item.t;
    trigger.placeholder = "Espressione pronunciata";
    trigger.maxLength = 160;
    const replacement = document.createElement("input");
    replacement.type = "text";
    replacement.value = displayReplacement(item.r);
    replacement.placeholder = "Sostituzione";
    replacement.maxLength = 600;
    replacement.title = "Usa \\n per un ritorno a capo e \\n\\n per un paragrafo.";
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "subtle";
    remove.textContent = "Elimina";
    remove.onclick = () => row.remove();
    row.append(trigger, replacement, remove);
    rows.append(row);
    return row;
  }

  async function open() {
    const current = ++opening;
    rows.replaceChildren();
    for (const item of commands) addRow(item);
    $("voiceCommandsError").textContent = "";
    saveButton.disabled = true;
    selectTab(lastTab ?? getEditorTab(), false);
    dialog.showModal();
    try {
      await hotwords.open();
      if (current === opening && dialog.open) saveButton.disabled = false;
    } catch (error) {
      if (current === opening && dialog.open) $("voiceCommandsError").textContent = "Impossibile caricare le hotwords: " + String(error.message || error);
    }
  }
  function close() { ++opening; hotwords.close(); dialog.close(); }
  dialog.addEventListener("close", () => { ++opening; hotwords.close(); });
  $("openVoiceCommands").onclick = open;
  $("cancelVoiceCommands").onclick = close;
  $("cancelVoiceCommandsTop").onclick = close;
  $("addVoiceCommand").onclick = () => {
    const row = addRow();
    row.scrollIntoView({block: "nearest"});
    row.firstElementChild.focus();
  };
  $("voiceCommandsForm").onsubmit = async event => {
    event.preventDefault();
    if (saving || saveButton.disabled) return;
    const current = opening;
    let commandsSaved = false;
    saving = true;
    saveButton.disabled = true;
    try {
      const next = [...rows.children].map(row => ({
        t: row.children[0].value.trim(),
        r: parseReplacement(row.children[1].value),
      }));
      if (next.some(command => !command.t)) throw new Error("Completa le espressioni oppure elimina le righe vuote.");
      if (next.length > 300) throw new Error("Massimo 300 comandi.");
      const words = hotwords.read();
      await invoke("Save", next);
      commands = normalizeVoiceCommands(next);
      commandsSaved = true;
      const state = await hotwords.save(words);
      if (current === opening && dialog.open) close();
      log("Comandi vocali e hotwords salvati.", String(commands.length) + " comandi vocali");
      if (state.pending) log("Hotwords: interrompi e riavvia il riconoscimento per applicare le modifiche.");
    } catch (error) {
      $("voiceCommandsError").textContent = (commandsSaved ? "Comandi vocali salvati. Hotwords non salvate: " : "") + String(error.message || error);
    } finally {
      saving = false;
      saveButton.disabled = false;
    }
  };
  return { get: () => commands.map(item => ({...item})) };
}
