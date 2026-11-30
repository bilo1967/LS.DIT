# LS.DIT — Windows projection transparency experiment

**Isolated test branch** `experiment/projection-transparency`. It contains a minimal Wails v3 application with two windows and no code, models, configuration, signaling or other assets from LS.DIT.

Run `LS.DIT-Transparency-Test.exe` from the GitHub Actions artifact. The control window changes the native caption (same window), native background mode (creates a fresh window) and HTML overlay opacity (same window). The separate projection displays fixed subtitles, a draggable grip when frameless, and a resize handle.

Test the sequence: fully transparent + native caption, remove caption, show caption, repeat with 50%/100% HTML background; switch native background to Solid and back to Transparent; use **Recreate** to see whether the native WebView is the problem. The caption-on-hover mode is deliberately experimental and may flicker.

Native transparency and HTML transparency are different settings; Wails v3 does not document a runtime SetBackgroundType method, so native mode changes are tested by recreating the projection window. Note exact Windows/WebView2 versions and whether the drag and resize hit tests still work after changing the native frame.

No production LS.DIT files are modified by this branch.
