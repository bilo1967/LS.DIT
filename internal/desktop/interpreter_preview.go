package desktop

import (
	"sync"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

// InterpreterPreviewState carries the latest local subtitle snapshot unchanged.
type InterpreterPreviewState struct {
	Text       string `json:"text"`
	Revision   uint64 `json:"revision"`
	Notice     string `json:"notice"`
	ResumeHint string `json:"resumeHint"`
}

// InterpreterPreviewService owns an independent reading window for the interpreter.
// Subtitle state is kept even before the window is first opened.
type InterpreterPreviewService struct {
	app *application.App

	windowMu sync.Mutex
	stateMu  sync.Mutex
	state    InterpreterPreviewState
	hasState bool
}

// Update accepts only newer snapshots, including explicit clears with empty text.
func (s *InterpreterPreviewService) Update(state InterpreterPreviewState) {
	s.stateMu.Lock()
	if s.hasState && state.Revision <= s.state.Revision {
		s.stateMu.Unlock()
		return
	}
	s.state, s.hasState = state, true
	s.stateMu.Unlock()
	// Events may arrive after a later snapshot; the renderer checks revisions too.
	if s.app != nil {
		s.app.Event.Emit("lsdit:interpreter-preview:text", state)
	}
}

// Snapshot supplies the current text after the renderer has subscribed to updates.
func (s *InterpreterPreviewService) Snapshot() InterpreterPreviewState {
	s.stateMu.Lock()
	defer s.stateMu.Unlock()
	return s.state
}

// Toggle hides or reveals the same WebView so text and font controls are retained.
func (s *InterpreterPreviewService) Toggle() bool {
	s.windowMu.Lock()
	defer s.windowMu.Unlock()
	if screen, ok := s.app.Window.GetByName("interpreter-preview"); ok {
		if screen.IsVisible() {
			screen.Hide()
			s.publishVisibility(false)
			return false
		}
		screen.Show()
		screen.Focus()
		s.publishVisibility(true)
		return true
	}
	s.openLocked()
	return true
}

// Hide leaves the existing window and its document available for the next toggle.
func (s *InterpreterPreviewService) Hide() {
	s.windowMu.Lock()
	defer s.windowMu.Unlock()
	if screen, ok := s.app.Window.GetByName("interpreter-preview"); ok {
		screen.Hide()
	}
	s.publishVisibility(false)
}

// openLocked creates an ordinary framed, resizable and opaque topmost window.
func (s *InterpreterPreviewService) openLocked() {
	screen := s.app.Window.NewWithOptions(application.WebviewWindowOptions{
		Name:             "interpreter-preview",
		Title:            "LS.DIT - Sottotitoli interprete",
		URL:              "http://wails.localhost/interpreter-preview.html",
		Width:            800,
		Height:           300,
		MinWidth:         320,
		MinHeight:        160,
		AlwaysOnTop:      true,
		BackgroundType:   application.BackgroundTypeSolid,
		BackgroundColour: application.NewRGBA(237, 242, 247, 255),
	})
	screen.RegisterHook(events.Common.WindowClosing, func(event *application.WindowEvent) {
		if s.app.Context().Err() != nil {
			return
		}
		event.Cancel()
		// Native hooks must not acquire windowMu: Toggle may be waiting for this UI thread.
		screen.Hide()
		s.publishVisibility(false)
	})
	screen.Center()
	screen.Show()
	s.publishVisibility(true)
}

// publishVisibility keeps the interpreter's toggle aligned with the native X button.
func (s *InterpreterPreviewService) publishVisibility(visible bool) {
	s.app.Event.Emit("lsdit:interpreter-preview:visibility", map[string]bool{"visible": visible})
}
