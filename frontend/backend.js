// Named Wails calls share the Go service package, independent of UI modules.
import { Call } from "/wails/runtime.js";

const SERVICE_PACKAGE = "github.com/bilo1967/LS.DIT/internal/desktop";

// Match the complete package path used by Wails' named bindings.
export function callService(service, method, ...args) {
  return Call.ByName(`${SERVICE_PACKAGE}.${service}.${method}`, ...args);
}
