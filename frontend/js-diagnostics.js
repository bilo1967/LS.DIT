// Bootstraps before application modules, so even failed imports are reported.
(function () {
  "use strict";
  const method = "github.com/bilo1967/LS.DIT/internal/desktop.FrontendDiagnosticsService.RecordError";
  const pending = [];
  let writing = false;
  let total = 0;
  let last = "";

  function describe(value) {
    if (value instanceof Error) return value.stack || value.message;
    if (typeof value === "string") return value;
    try { return JSON.stringify(value); } catch { return String(value); }
  }
  async function flush() {
    if (writing || !pending.length) return;
    writing = true;
    try {
      const {Call} = await import("/wails/runtime.js");
      while (pending.length) {
        const item = pending[0];
        await Call.ByName(method, item.kind, item.message, item.source, item.stack);
        pending.shift();
      }
    } catch {
      // The native runtime may not yet be ready; preserve the bounded queue.
    } finally { writing = false; }
  }
  function report(kind, message, source = "", stack = "") {
    if (total >= 100) return;
    const entry = {kind, message:String(message).slice(0,16000),
      source:String(source).slice(0,1000), stack:String(stack).slice(0,16000)};
    const signature = [entry.kind, entry.message, entry.source].join("|");
    if (signature === last) return;
    last = signature;
    total++;
    pending.push(entry);
    // Keep an on-screen fallback if the native Wails bridge is also broken.
    if (kind === "error" || kind === "rejection" || kind === "startup") {
      const show = () => {
        if (!document.body) return;
        let panel = document.getElementById("jsStartupError");
        if (!panel) {
          panel = document.createElement("div");
          panel.id = "jsStartupError";
          panel.setAttribute("role", "alert");
          panel.style.cssText = "position:fixed;left:12px;right:12px;bottom:12px;z-index:2147483647;" +
            "padding:12px;background:#fff0ee;color:#7a1515;border:2px solid #b42626;" +
            "border-radius:8px;font:13px/1.4 sans-serif;white-space:pre-wrap;overflow-wrap:anywhere";
          document.body.append(panel);
        }
        panel.textContent = "Errore JavaScript LS.DIT: " + entry.message +
          "\n" + entry.source + "\n" +
          "Dettagli: debug/js-errors.log (se il bridge Wails è disponibile)";
      };
      if (document.body) show();
      else document.addEventListener("DOMContentLoaded", show, {once:true});
    }
    void flush();
  }
  window.addEventListener("error", event => {
    report("error", event.message || "Failed resource or script",
      event.filename ? event.filename + ":" + event.lineno + ":" + event.colno :
        event.target?.src || event.target?.href || "",
      event.error?.stack || "");
  }, true);
  window.addEventListener("unhandledrejection", event => {
    report("rejection", describe(event.reason), location.href, event.reason?.stack || "");
  });
  const originalError = console.error.bind(console);
  console.error = (...values) => {
    originalError(...values);
    report("console", values.map(describe).join(" "), location.href);
  };
  // Retry pending reports once native runtime initialization has completed.
  window.addEventListener("load", () => void flush());
  // A failed early bridge call must not permanently discard pending reports.
  // Limit retries to active failure reports; normal launches do no work.
  setInterval(() => { if (pending.length) void flush(); }, 2000);
  // Run independently of the load event: pending top-level module awaits can
  // themselves prevent that event from firing.
  setTimeout(() => {
    if (document.getElementById("settingsForm") && !window.__lsditSettingsReady)
      report("startup", "Il caricamento delle impostazioni non è stato completato.", location.href);
  }, 10000);
  window.__lsditReportStartup = value => report("startup", describe(value), location.href);
})();
