package desktop

import (
	"fmt"
	"log"
	"sync"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

// ProjectionService owns the Room's independent native display window.
// Window operations and delayed geometry writes have separate locks.
type ProjectionService struct {
	app           *application.App
	config        *ConfigService
	buildNumber   string
	mu            sync.Mutex
	cropped       bool
	restoreWidth  int
	restoreHeight int
	hideTitlebar  bool
	alwaysOnTop   bool

	geometryMu         sync.Mutex
	geometryTimer      *time.Timer
	geometryGeneration uint64
	geometryStopped    bool
}

// Open creates or reveals the projection without reloading an existing view.
func (s *ProjectionService) Open() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.openLocked()
}

// openLocked restores native geometry and installs handlers once per window.
func (s *ProjectionService) openLocked() {
	if existing, ok := s.app.Window.GetByName("projection"); ok {
		existing.Show()
		existing.Focus()
		s.publishVisibility(true)
		return
	}
	s.cropped = false
	prefs, err := s.config.LoadPreferences()
	if err != nil {
		log.Printf("Projection preferences: %v", err)
	}
	bounds := prefs.Room.Projection
	width, height := 960, 240
	if bounds != nil && bounds.valid() {
		width, height = bounds.Width, bounds.Height
	}
	screen := s.app.Window.NewWithOptions(application.WebviewWindowOptions{
		Name:             "projection",
		Title:            fmt.Sprintf("LS.DIT - Proiezione (build %s)", s.buildNumber),
		URL:              "http://wails.localhost/projection.html",
		Width:            width,
		Height:           height,
		MinWidth:         160,
		MinHeight:        60,
		AlwaysOnTop:      s.alwaysOnTop,
		Frameless:        s.hideTitlebar,
		BackgroundType:   application.BackgroundTypeTranslucent,
		BackgroundColour: application.NewRGBA(0, 0, 0, 0),
	})
	// Transparent frameless windows retain resize handles but hide the DWM border.
	if err := setProjectionDWMBorder(screen, s.hideTitlebar); err != nil {
		log.Printf("DWM projection border: %v", err)
	}
	// Hiding preserves the stream/crop; shutdown still closes the native window.
	screen.RegisterHook(events.Common.WindowClosing, func(event *application.WindowEvent) {
		if s.app.Context().Err() != nil {
			return
		}
		event.Cancel()
		screen.Hide()
		s.publishVisibility(false)
	})
	if bounds != nil && bounds.valid() {
		screen.SetPosition(bounds.X, bounds.Y)
	} else {
		screen.Center()
	}
	remember := func(event *application.WindowEvent) {
		x, y := screen.Position()
		w, h := screen.Size()
		s.rememberGeometry(ProjectionBounds{X: x, Y: y, Width: w, Height: h})
	}
	screen.OnWindowEvent(events.Common.WindowDidMove, remember)
	screen.OnWindowEvent(events.Common.WindowDidResize, remember)
	screen.Show()
	s.publishVisibility(true)
}

// rememberGeometry coalesces move/resize events. A timer that already fired may
// still be waiting for the lock, so the generation guards against stale writes.
func (s *ProjectionService) rememberGeometry(bounds ProjectionBounds) {
	if !bounds.valid() {
		return
	}
	s.geometryMu.Lock()
	defer s.geometryMu.Unlock()
	if s.geometryStopped {
		return
	}
	s.geometryGeneration++
	generation := s.geometryGeneration
	if s.geometryTimer != nil {
		s.geometryTimer.Stop()
	}
	s.geometryTimer = time.AfterFunc(650*time.Millisecond, func() {
		s.geometryMu.Lock()
		defer s.geometryMu.Unlock()
		if s.geometryStopped || generation != s.geometryGeneration {
			return
		}
		s.geometryTimer = nil
		s.saveGeometry(bounds)
	})
}

// saveGeometry reports persistence failures without disrupting the live display.
func (s *ProjectionService) saveGeometry(bounds ProjectionBounds) {
	if err := s.config.SaveProjectionBounds(bounds); err != nil {
		log.Printf("Projection geometry: %v", err)
	}
}

// Toggle shows or hides the same projection, keeping its media and selection.
func (s *ProjectionService) Toggle() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if screen, ok := s.app.Window.GetByName("projection"); ok && screen.IsVisible() {
		screen.Hide()
		s.publishVisibility(false)
		return false
	}
	s.openLocked()
	return true
}

// publishVisibility keeps the main window's button aligned with native actions.
func (s *ProjectionService) publishVisibility(visible bool) {
	s.app.Event.Emit("sadit:projection:visibility", map[string]bool{"visible": visible})
}

// SetTitlebarHidden changes the frame without recreating the WebView.
func (s *ProjectionService) SetTitlebarHidden(hidden bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.hideTitlebar = hidden
	if screen, ok := s.app.Window.GetByName("projection"); ok {
		screen.SetFrameless(hidden)
		if err := setProjectionDWMBorder(screen, hidden); err != nil {
			log.Printf("DWM projection border: %v", err)
		}
		screen.ExecJS(fmt.Sprintf("document.documentElement.classList.toggle('frameless', %t)", hidden))
	}
}

// SetAlwaysOnTop updates stacking order without recreating the WebView.
func (s *ProjectionService) SetAlwaysOnTop(enabled bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.alwaysOnTop = enabled
	if screen, ok := s.app.Window.GetByName("projection"); ok {
		screen.SetAlwaysOnTop(enabled)
	}
}

// IsTitlebarHidden supplies the drag-handle state when the projection page loads.
func (s *ProjectionService) IsTitlebarHidden() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.hideTitlebar
}

// SubtitleTransparency supplies the saved text-background transparency.
func (s *ProjectionService) SubtitleTransparency() int {
	prefs, err := s.config.LoadPreferences()
	if err != nil {
		return 0
	}
	return prefs.Room.SubtitleTransparency
}

// SaveSubtitleTransparency changes only the projection's saved slider value.
func (s *ProjectionService) SaveSubtitleTransparency(value int) error {
	return s.config.saveSubtitleTransparency(value)
}

// ApplyCrop fits the selection while retaining the original size for Restore.
func (s *ProjectionService) ApplyCrop(width, height, viewportWidth, viewportHeight int) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if width < 1 || height < 1 || width > 16384 || height > 16384 || viewportWidth < 1 || viewportHeight < 1 {
		return fmt.Errorf("invalid crop size: %d x %d", width, height)
	}
	screen, ok := s.app.Window.GetByName("projection")
	if !ok {
		return fmt.Errorf("projection window is closed")
	}
	windowWidth, windowHeight := screen.Size()
	if !s.cropped {
		s.restoreWidth, s.restoreHeight = windowWidth, windowHeight
		s.cropped = true
	}
	// Native sizes include borders/titlebar; selections use content pixels.
	screen.SetSize(max(160, width+max(0, windowWidth-viewportWidth)),
		max(60, height+max(0, windowHeight-viewportHeight)))
	return nil
}

// Restore returns to the size preceding the crop without closing the projection.
func (s *ProjectionService) Restore() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if screen, ok := s.app.Window.GetByName("projection"); ok && s.cropped {
		screen.SetSize(s.restoreWidth, s.restoreHeight)
	}
	s.cropped = false
}

// FlushGeometry saves the final native bounds and prevents delayed timers from
// overwriting them after shutdown has begun.
func (s *ProjectionService) FlushGeometry() {
	// Native window queries may wait for the UI thread, whose move/resize
	// handlers also use geometryMu. Never hold that lock during those calls.
	var bounds *ProjectionBounds
	if screen, ok := s.app.Window.GetByName("projection"); ok {
		x, y := screen.Position()
		w, h := screen.Size()
		current := ProjectionBounds{X: x, Y: y, Width: w, Height: h}
		if current.valid() {
			bounds = &current
		}
	}
	s.geometryMu.Lock()
	defer s.geometryMu.Unlock()
	s.geometryStopped = true
	s.geometryGeneration++
	if s.geometryTimer != nil {
		s.geometryTimer.Stop()
		s.geometryTimer = nil
	}
	if bounds != nil {
		s.saveGeometry(*bounds)
	}
}
