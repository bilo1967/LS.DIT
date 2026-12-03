// Main-window control for the interpreter's independent subtitle reading window.
import { Events } from "/wails/runtime.js";
import { callService } from "./backend.js";

export function initInterpreterPreview({ button, getSnapshot, failure }) {
  let controls = Promise.resolve();
  let lifecycle = 0;
  let visibilityEvents = 0;
  let toggling = false;

  function visibility(visible) {
    button.setAttribute("aria-pressed", String(visible));
    button.title = visible ? "Nascondi sottotitoli interprete" : "Mostra sottotitoli interprete";
    button.setAttribute("aria-label", button.title);
  }
  Events.On("lsdit:interpreter-preview:visibility", event => {
    visibilityEvents++;
    visibility(!!event.data?.visible);
  });
  visibility(false);

  function sync(snapshot) {
    return callService("InterpreterPreviewService", "Update", {
      text: snapshot.final, revision: snapshot.revision,
      ...(snapshot.notice !== undefined ? {notice: snapshot.notice, resumeHint: snapshot.resumeHint} : {}),
    });
  }

  // Serialize window actions so a role change cannot be overtaken by a pending open.
  function enqueue(action) {
    const pending = controls.then(action);
    controls = pending.catch(() => {});
    return pending;
  }

  button.onclick = async () => {
    if (toggling) return;
    toggling = true;
    button.disabled = true;
    const generation = lifecycle;
    try {
      await enqueue(async () => {
        if (generation !== lifecycle) return;
        // Opening after several phrases must immediately show the complete history.
        await sync(getSnapshot());
        if (generation !== lifecycle) return;
        const eventVersion = visibilityEvents;
        const visible = await callService("InterpreterPreviewService", "Toggle");
        // A native X event may have arrived before this bridge response.
        if (generation === lifecycle && eventVersion === visibilityEvents) visibility(visible);
      });
    } catch (error) {
      failure("Non riesco a mostrare o nascondere i sottotitoli interprete.", error);
    } finally {
      toggling = false;
      button.disabled = false;
    }
  };

  return {
    // Revision checks in the native service keep concurrent updates in order.
    async update(snapshot) {
      try { await sync(snapshot); }
      catch (error) { failure("Non riesco ad aggiornare i sottotitoli interprete.", error); }
    },
    async hide() {
      lifecycle++;
      try {
        await enqueue(async () => {
          await callService("InterpreterPreviewService", "Hide");
          visibility(false);
        });
      } catch (error) {
        failure("Non riesco a nascondere i sottotitoli interprete.", error);
      }
    },
  };
}
