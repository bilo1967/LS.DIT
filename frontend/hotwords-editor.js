// Edit the conference vocabulary without restarting an active recognizer.
import { callService } from "./backend.js";

const $ = id => document.getElementById(id);
const invoke = (method, ...args) => callService("HotWordsService", method, ...args);
const modelLabels = {"64": "Community 64-L", "128": "Community 128-L", pro32: "Pro 32-L"};
const languageLabels = {IT: "Italiano", EN: "Inglese", ES: "Spagnolo", DE: "Tedesco", FR: "Francese",
  PT: "Portoghese", JP: "Giapponese", BG: "Bulgaro", PL: "Polacco", SV: "Svedese"};
const tokenizationLabels = {greedy: "Longest match", dynamic: "Metodo precedente"};
const minBoost = 0.1;
const maxBoost = 5;

// Match the range control's limits and step, including settings from older builds.
function sliderBoost(value) {
  return Math.round(Math.min(maxBoost, Math.max(minBoost, value)) * 10) / 10;
}

// Runtime reports carry catalog filenames; render the language and model instead.
function modelLabel(id) {
  if (modelLabels[id]) return modelLabels[id];
  const match = /^Kroko-([A-Z]{2})-(Community|Pro)-([1-9]\d*)-L-Streaming-(\d{3})\.data$/.exec(id);
  if (!match) return String(id);
  const [, language, tier, chunks, version] = match;
  return `${languageLabels[language] || language} · ${tier} ${chunks}-L${tier === "Pro" ? " · " + version : ""}`;
}

// The persisted format is a UTF-8 list, with one word or short phrase per line.
function phrases(text) {
  return String(text ?? "").split(/\r\n?|\n/).map(line => line.trim()).filter(Boolean);
}

// Match the backend's phrase keys while preserving case and the visible spelling.
function phraseKey(text) {
  return String(text).trim().normalize("NFC").replace(/\p{White_Space}+/gu, " ").replace(/^ | $/g, "");
}

// Keep user text and runtime diagnostics out of HTML parsing.
function textElement(parent, tag, text, className = "") {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  parent.append(element);
  return element;
}

// Draft changes remain local until the shared editor's Save button is pressed.
export function initHotWords({ dialog }) {
  const rows = $("hotWordsRows");
  const slider = $("hotWordsBoost");
  const details = $("hotWordsDetails");
  const panel = $("hotWordsPanel");
  let loaded = false;
  let saved = {text: "", boost: 1.5, tokenization: "greedy"};
  let boost = 1.5;
  let tokenization = "greedy";
  let state = {active: false, pending: false, status: {mode: "inactive"}};
  let statusError = "";
  let generation = 0;
  let timer;
  let statusRequest;
  let statusGeneration = -1;

  // Serialize the draft separately from validation so input events cannot throw.
  function draft() {
    const text = [];
    const biases = new Map();
    for (const row of rows.children) {
      const phrase = row.firstElementChild.value.trim();
      const field = row.children[1];
      const specific = field.value.trim();
      if (phrase) text.push(phrase);
      if (specific || field.validity?.badInput) biases.set(phraseKey(phrase), specific ? Number(specific) : NaN);
    }
    const value = {text: text.join("\n"), boost, tokenization};
    if (biases.size) value.biases = Object.fromEntries(biases);
    return value;
  }

  // Empty draft rows are harmless; an empty saved list disables managed hotwords.
  function read() {
    if (!loaded) throw new Error("Attendi il caricamento delle hotwords prima di salvare.");
    if (!Number.isFinite(boost) || boost < minBoost || boost > maxBoost) throw new Error("Il bias deve essere compreso tra 0,1 e 5.");
    const seen = new Map();
    for (const row of rows.children) {
      const phrase = phraseKey(row.firstElementChild.value);
      const field = row.children[1];
      const raw = field.value.trim();
      if (!phrase && (raw || field.validity?.badInput)) throw new Error("Inserisci una hotword per il bias specificato oppure svuota il bias.");
      if (!phrase) continue;
      const specific = raw ? Number(raw) : undefined;
      if (field.validity?.badInput || (specific !== undefined && (!Number.isFinite(specific) || Math.abs(specific) > maxBoost)))
        throw new Error(`Il bias di «${phrase}» deve essere compreso tra -5 e 5, oppure lasciato vuoto.`);
      if (seen.has(phrase) && seen.get(phrase) !== specific)
        throw new Error(`La voce «${phrase}» compare più volte con bias diversi.`);
      seen.set(phrase, specific);
    }
    const value = draft();
    if (value.text.includes("\0")) throw new Error("Le hotwords contengono un carattere non valido.");
    return value;
  }

  // Distinguish an unsaved draft, a pending saved list, and the active decoder.
  function updateNotice() {
    const notice = $("hotWordsNotice");
    const changed = loaded && JSON.stringify(draft()) !== JSON.stringify(saved);
    notice.classList.toggle("pending", changed || state.pending);
    if (!loaded) notice.textContent = "Caricamento delle hotwords…";
    else if (changed) notice.textContent = state.active
      ? "Modifiche non salvate. Dopo il salvataggio, interrompi e riavvia il riconoscimento per applicarle."
      : "Modifiche non salvate. Dopo il salvataggio saranno applicate al prossimo avvio del riconoscimento.";
    else if (state.pending) notice.textContent = "Modifiche salvate: interrompi e riavvia il riconoscimento per applicarle.";
    else notice.textContent = "Le modifiche alle hotwords saranno applicate al prossimo avvio del riconoscimento.";
  }

  // Add and Clear only alter the visible draft; Cancel can always discard them.
  function updateRows() {
    $("hotWordsEmpty").hidden = rows.children.length !== 0;
    $("clearHotWords").disabled = !loaded || rows.children.length === 0;
    updateNotice();
  }

  // Input rows make individual removal and clearing a conference list immediate.
  function addRow(value = "", specificBias) {
    const row = document.createElement("div");
    row.className = "hotwords-row";
    const input = document.createElement("input");
    input.type = "text";
    input.value = value;
    input.placeholder = "Nome, sigla o breve frase";
    input.setAttribute("aria-label", "Hotword");
    input.oninput = updateNotice;
    // Enter adds the next draft row instead of submitting the shared form.
    input.onkeydown = event => {
      if (event.key !== "Enter" || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      if (input.value.trim() && !event.repeat) addDraftRow();
    };
    const bias = document.createElement("input");
    bias.type = "number";
    bias.className = "hotwords-row-bias";
    bias.min = String(-maxBoost);
    bias.max = String(maxBoost);
    bias.step = "any";
    bias.value = specificBias === undefined ? "" : String(specificBias);
    bias.placeholder = "Globale";
    bias.title = "Vuoto: bias globale; positivo: favorisce; negativo: penalizza; 0: disattiva la voce.";
    bias.setAttribute("aria-label", "Bias della voce (vuoto: globale)");
    bias.setAttribute("aria-describedby", "hotWordsRowBiasHelp");
    bias.oninput = updateNotice;
    bias.onkeydown = input.onkeydown;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "subtle";
    remove.textContent = "Elimina";
    remove.onclick = () => { row.remove(); updateRows(); };
    row.append(input, bias, remove);
    rows.append(row);
    return row;
  }

  // A stopped session's report is useful, but is never described as active.
  function renderStatus() {
    const target = $("hotWordsStatus");
    target.replaceChildren();
    if (statusError) textElement(target, "p", statusError, "error");
    const status = state.status || {};
    const mode = status.mode || "inactive";
    if (status.model) {
      const label = modelLabel(status.model);
      textElement(target, "p", `${state.active ? "Modello attivo" : "Ultimo avvio"}: ${label}`);
    }
    const descriptions = {
      inactive: "Avvia il riconoscimento per verificare il caricamento delle hotwords.",
      starting: "Caricamento del modello in corso.",
      off: "Hotwords disattivate: nessuna voce attiva.",
      loaded: `${Number(status.loaded) || 0} sequenze caricate nel decoder.`,
      error: "Le hotwords non sono state caricate correttamente.",
      unconfirmed: "Il decoder non ha confermato il caricamento delle hotwords."
    };
    textElement(target, "p", descriptions[mode] || "Stato delle hotwords non disponibile.");
    if (!state.active && mode !== "inactive") textElement(target, "p", "Riconoscimento fermo. Il report si riferisce all'ultimo avvio.");
    if (state.pending) textElement(target, "p", "Questo report riguarda la lista già caricata. Le modifiche salvate sono in attesa del riavvio.");
    if (Object.hasOwn(tokenizationLabels, status.tokenization)) textElement(target, "p", "Tokenizzazione: " + tokenizationLabels[status.tokenization]);
    if (status.vocabularySize) textElement(target, "p", `Vocabolario: ${status.vocabularySize} token.`);
    if (status.vocabularyWarning) textElement(target, "p", status.vocabularyWarning, "error");
    if (status.error) textElement(target, "p", status.error, "error");
    if (Array.isArray(status.entries) && status.entries.length) {
      const list = document.createElement("ul");
      for (const entry of status.entries) {
        const row = document.createElement("li");
        textElement(row, "strong", entry.phrase || "");
        if (entry.disabled) textElement(row, "p", "Voce disattivata (bias 0).");
        else if (Number.isFinite(entry.score)) textElement(row, "p", "Bias: " + entry.score.toLocaleString("it-IT", {maximumSignificantDigits: 6}));
        if (entry.tokenization === "dynamic-fallback") textElement(row, "p", "Ripiego sul metodo precedente");
        for (const sequence of entry.sequences || []) textElement(row, "code", sequence);
        if (entry.error) textElement(row, "p", entry.error, "error");
        list.append(row);
      }
      target.append(list);
    }
    updateNotice();
  }

  // Poll diagnostics only while they are visible, with no overlapping requests.
  function scheduleStatus() {
    clearTimeout(timer);
    if (dialog.open && !panel.hidden && details.open) timer = setTimeout(() => {
      if (dialog.open && !panel.hidden && details.open) void refreshStatus();
    }, 1500);
  }

  // Status failures should not prevent editing a successfully loaded vocabulary.
  function refreshStatus() {
    const current = generation;
    if (statusRequest && statusGeneration === current) return statusRequest;
    clearTimeout(timer);
    statusGeneration = current;
    statusRequest = (async () => {
      try {
        const next = await invoke("Status");
        if (current !== generation || !dialog.open) return;
        state = next;
        statusError = "";
      } catch (error) {
        if (current !== generation || !dialog.open) return;
        statusError = "Stato modello non disponibile: " + String(error.message || error);
      }
      renderStatus();
      scheduleStatus();
    })().finally(() => { if (statusGeneration === current) statusRequest = null; });
    return statusRequest;
  }

  // Reload persisted data every time so closing without saving really cancels.
  async function open() {
    const current = ++generation;
    clearTimeout(timer);
    loaded = false;
    rows.replaceChildren();
    $("addHotWord").disabled = true;
    slider.disabled = true;
    updateRows();
    const value = await invoke("Load");
    if (current !== generation || !dialog.open) return;
    saved = {text: phrases(value.text).join("\n"), boost: Number(value.boost), tokenization: value.tokenization || "greedy"};
    if (!Number.isFinite(saved.boost) || saved.boost <= 0) throw new Error("Il bias salvato non è valido.");
    if (!Object.hasOwn(tokenizationLabels, saved.tokenization)) throw new Error("Il metodo di tokenizzazione salvato non è valido.");
    if (value.biases != null && (typeof value.biases !== "object" || Array.isArray(value.biases)))
      throw new Error("I bias delle singole voci non sono validi.");
    boost = sliderBoost(saved.boost);
    tokenization = saved.tokenization;
    const biases = new Map();
    for (const phrase of phrases(saved.text)) {
      const key = phraseKey(phrase);
      const specific = Object.hasOwn(value.biases || {}, key) ? value.biases[key] : undefined;
      if (specific !== undefined) {
        if (!Number.isFinite(specific) || Math.abs(specific) > maxBoost) throw new Error(`Il bias salvato di «${phrase}» non è valido.`);
        biases.set(key, specific);
      }
      addRow(phrase, specific);
    }
    if (biases.size) saved.biases = Object.fromEntries(biases);
    slider.value = String(boost);
    $("hotWordsBoostValue").textContent = boost.toLocaleString("it-IT", {maximumFractionDigits: 1});
    loaded = true;
    $("addHotWord").disabled = false;
    slider.disabled = false;
    updateRows();
    await refreshStatus();
  }

  // Save settings only; the backend applies them on a later recognition start.
  async function save(value) {
    const current = ++generation;
    clearTimeout(timer);
    try {
      const next = await invoke("Save", value);
      if (current === generation && dialog.open) {
        saved = {...value};
        state = next;
        statusError = "";
        renderStatus();
      }
      return next;
    } finally {
      if (current === generation) scheduleStatus();
    }
  }

  function close() { ++generation; clearTimeout(timer); }
  function show() { if (loaded) void refreshStatus(); }
  function addDraftRow() {
    const row = addRow();
    updateRows();
    row.scrollIntoView({block: "nearest"});
    row.firstElementChild.focus();
  }
  $("addHotWord").onclick = addDraftRow;
  $("clearHotWords").onclick = () => { rows.replaceChildren(); updateRows(); };
  slider.oninput = () => {
    boost = sliderBoost(Number(slider.value));
    slider.value = String(boost);
    $("hotWordsBoostValue").textContent = boost.toLocaleString("it-IT", {maximumFractionDigits: 1});
    updateNotice();
  };
  details.ontoggle = () => { if (details.open && loaded) void refreshStatus(); else clearTimeout(timer); };
  return {open, close, show, read, save};
}
