# LS.DIT — Windows projection transparency experiment

**Isolated test branch** `experiment/projection-transparency`. It contains a minimal Wails v3 application with two windows and no code, models, configuration, signaling or other assets from LS.DIT.

Run `LS.DIT-Transparency-Test.exe` from the GitHub Actions artifact. The control window changes the native caption (same window), native background mode (creates a fresh window) and HTML overlay opacity (same window). The separate projection displays fixed subtitles, a draggable grip when frameless, and a resize handle.

Test the sequence: fully transparent + native caption, remove caption, show caption, repeat with 50%/100% HTML background; switch native background to Solid and back to Transparent; use **Recreate** to see whether the native WebView is the problem. The caption-on-hover mode is deliberately experimental and may flicker.

Native transparency and HTML transparency are different settings; Wails v3 does not document a runtime SetBackgroundType method, so native mode changes are tested by recreating the projection window. Note exact Windows/WebView2 versions and whether the drag and resize hit tests still work after changing the native frame.

No production LS.DIT files are modified by this branch.

## New experiments (v2)

- **Hide only WS_CAPTION (Win32):** removes just the native caption style on the existing HWND using `SetWindowLongPtrW` and `SetWindowPos(SWP_FRAMECHANGED)`, while leaving Wails `Frameless` set to false. This is deliberately unsupported by Wails and may affect client-area sizing or stop working after native frame transitions. It is distinct from `SetFrameless(true)`.
- **WebView2 CompositionController:** recreates the projection using Wails `Windows.WebView2CompositionHosting` to test an alternative compositor. Compare frame-on, true frameless, and WS_CAPTION-only with transparent/translucent native backgrounds.

Suggested tests: Start with standard hosting, transparent background, 0% HTML backdrop, native frame. Click **Hide only WS_CAPTION**. Observe if transparency remains and if drag/resize work. Restore with **Con caption**; test 50% opacity. Repeat with CompositionController. Recreate and test directly in each frame state. Track shifts in subtitle position and flickering.

## DWM edge tests (v3)

Windows 11 may retain a thin non-client resize strip or DWM-drawn border after removing WS_CAPTION. Compare the two independent controls **Disable rounded corners** (DWMWA_WINDOW_CORNER_PREFERENCE=33, DWMWCP_DONOTROUND=1) and **Hide DWM border** (DWMWA_BORDER_COLOR=34, DWMWA_COLOR_NONE). Each acts on the existing HWND, without changing the Wails Frameless option or recreating it. DWM APIs require Windows 11 build 22000 or later. Neither control removes the WS_THICKFRAME resize area; if the strip remains, it is likely non-client layout rather than painted DWM decoration.

## Win32 resize-frame isolation (v4)

After applying **Hide only WS_CAPTION**, test **Remove WS_THICKFRAME** without recreating the window. Observe whether the residual top strip disappears, whether text changes position, and whether native edge resize and the HTML resize handle still work. **Keep WS_THICKFRAME** restores it. This setting is preserved when recreating the window. Compare combinations with DWM corners/border settings. Removing WS_THICKFRAME is a diagnostic test, not a proposed production default: it may disable normal resize interactions.
