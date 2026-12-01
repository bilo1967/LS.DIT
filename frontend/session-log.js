// Session log panel and ordered persistence to the optional portable logs/ folder.
// Hidden diagnostics remain available through Copy, and interim text uses one row.
import { callService } from "./backend.js";

const essentialLog = /sottotitoli|kroko pronto|kroko pro:|kroko: microfono|scaricamento modello|modello .*scaricato|modello .*già presente|per usare il modello|riconoscimento vocale|trascrizione:|modalità|PIN creato|canale chat|collegat[oa]|disconness|audio della sala acquisito|audio della sala ricevuto|video dell'interprete ricevuto|flusso remoto ricevuto|finestra selezionata|condivisione|sessione terminata|proiezione attiva|video collegato alla finestra|finestra condivisa modificata|nuova finestra|ingresso audio della sala modificato|microfono non autorizzato|autorizzare l'ascolto|non riesco|impossibile|interrotta|scollegat[oa]/i;

// Own panel entries and disk ordering independently of connection/media state.
export function initSessionLog({element, getRole}) {
  let writeQueue = Promise.resolve();
  let provisional = null;

  // Session rotations and entries must reach Go in exactly the caller's order.
  function persist(method, ...args) {
    writeQueue = writeQueue.then(() => callService("LogService", method, ...args))
      .catch(error => console.warn("LS.DIT log file:", error));
    return writeQueue;
  }

  // Use textContent for recognizer/network content, including technical details.
  function entry(message, level, visible) {
    const item = document.createElement("div");
    item.className = "log-entry " + level + (visible ? "" : " diagnostic");
    const time = document.createElement("span");
    time.className = "time";
    time.textContent = new Date().toLocaleTimeString();
    const caption = document.createElement("span");
    caption.className = "message";
    caption.textContent = message;
    item.append(time, caption);
    element.append(item);
    return item;
  }

  // Keep the full diagnostic history while filtering the ordinary panel view.
  function log(message, technical = "", level = "info") {
    const visible = level === "error" || level === "transcript" || level === "interim" ||
      level === "recognition-stopped" || level === "recognition-running" ||
      (level !== "diagnostic" && essentialLog.test(message));
    const item = entry(message, level, visible);
    if (technical) {
      const details = document.createElement("div");
      details.className = "detail";
      details.textContent = technical;
      item.append(details);
    }
    element.scrollTop = element.scrollHeight;
    if (getRole()) persist("AppendLog", String(message), String(technical), String(level));
  }

  // Replace the one provisional row; identical ASR updates need no DOM or I/O.
  function interim(text) {
    if (!text) { provisional?.remove(); provisional = null; return; }
    const message = "Parziale: " + text;
    if (!provisional?.isConnected) provisional = entry(message, "interim", true);
    else {
      const caption = provisional.querySelector(".message");
      if (caption.textContent === message) return;
      caption.textContent = message;
    }
    element.scrollTop = element.scrollHeight;
    if (getRole()) persist("AppendLog", message, "", "interim");
  }

  // Clearing the panel leaves already persisted session files available.
  function clear() { element.replaceChildren(); provisional = null; }

  // Copy includes hidden diagnostics, using the same displayed messages/details.
  function text() {
    return [...element.querySelectorAll(".log-entry")].map(item => {
      const time = item.querySelector(".time")?.textContent || "";
      const message = item.querySelector(".message")?.textContent || "";
      const detail = item.querySelector(".detail")?.textContent || "";
      return time + " " + message + (detail ? "\n    " + detail : "");
    }).join("\n");
  }
  return {log, interim, persist, clear, text};
}
