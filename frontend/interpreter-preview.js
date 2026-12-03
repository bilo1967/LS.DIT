import { Events } from "/wails/runtime.js";
import { callService } from "./backend.js";

const viewport = document.getElementById("previewViewport");
const transcript = document.getElementById("previewText");
const placeholder = document.getElementById("previewPlaceholder");
const notice = document.getElementById("previewNotice");
const noticeText = document.getElementById("previewNoticeText");
const resumeHint = document.getElementById("previewResumeHint");
const decrease = document.getElementById("previewFontDecrease");
const increase = document.getElementById("previewFontIncrease");
let lastRevision = -1;
let fontSize = 32;
let scrollPending = false;

function showLatestLines() {
  if (scrollPending) return;
  scrollPending = true;
  requestAnimationFrame(() => {
    scrollPending = false;
    viewport.scrollTop = viewport.scrollHeight;
  });
}

function render(snapshot) {
  if (!snapshot || typeof snapshot.text !== "string" ||
      !Number.isSafeInteger(snapshot.revision) || snapshot.revision < 0 ||
      snapshot.revision <= lastRevision) return;
  lastRevision = snapshot.revision;
  // Snapshots include retroactive corrections and explicit empty clears.
  transcript.textContent = snapshot.text;
  notice.hidden = !snapshot.notice;
  noticeText.textContent = String(snapshot.notice || "");
  resumeHint.textContent = String(snapshot.resumeHint || "");
  placeholder.hidden = snapshot.text.length > 0 || !notice.hidden;
  showLatestLines();
}

function resizeFont(delta) {
  fontSize = Math.min(96, Math.max(16, fontSize + delta));
  viewport.style.setProperty("--subtitle-size", fontSize + "px");
  decrease.disabled = fontSize === 16;
  increase.disabled = fontSize === 96;
  showLatestLines();
}

decrease.onclick = () => resizeFont(-4);
increase.onclick = () => resizeFont(4);
resizeFont(0);
new ResizeObserver(showLatestLines).observe(viewport);

// Listen before loading: an event can carry a newer revision while Snapshot is pending.
Events.On("lsdit:interpreter-preview:text", event => render(event.data));
callService("InterpreterPreviewService", "Snapshot")
  .then(render)
  .catch(error => console.error("Caricamento sottotitoli interprete:", error));
