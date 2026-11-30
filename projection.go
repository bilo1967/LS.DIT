package main

import (
	"fmt"
	"sync"
 "time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

// ProjectionService manages a separate room-side display window.
type ProjectionService struct {
	app *application.App
	mu sync.Mutex
	cropped bool
	restoreWidth int
	restoreHeight int
	hideTitlebar bool
 alwaysOnTop bool
 geometryMu sync.Mutex
 geometryTimer *time.Timer
}

// Open creates or reveals the independent subtitle projection window.
func (s *ProjectionService) Open() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.openLocked()
}

// openLocked reveals the existing window without reloading its crop or video.
func (s *ProjectionService) openLocked() {
	if existing, ok := s.app.Window.GetByName("projection"); ok {
		existing.Show()
		existing.Focus()
		s.publishVisibility(true)
		return
	}
	s.cropped = false
 prefs:=defaultPreferences()
 _=readJSON("preferences.json",&prefs)
 bounds:=prefs.Room.Projection
 width,height:=960,240
 if bounds!=nil && bounds.valid(){width,height=bounds.Width,bounds.Height}
	screen := s.app.Window.NewWithOptions(application.WebviewWindowOptions{
		Name: "projection",
		Title: fmt.Sprintf("LS.DIT - Proiezione (build %s)", buildNumber),
		URL: "http://wails.localhost/projection.html",
		Width: width,
		Height: height,
		MinWidth: 160,
		MinHeight: 60,
		AlwaysOnTop: s.alwaysOnTop,
		Frameless: s.hideTitlebar,
        BackgroundType: application.BackgroundTypeTranslucent,
        BackgroundColour: application.NewRGBA(0,0,0,0),
	})
	// The transparency experiment requires no native DWM border while frameless.
    // Keep the standard border if the native caption is visible.
    if err:=setProjectionDWMBorder(screen,s.hideTitlebar);err!=nil {fmt.Println("DWM projection border:",err)}
	// The system close button also hides; actual app shutdown must still close it.
	screen.RegisterHook(events.Common.WindowClosing, func(event *application.WindowEvent) {
		if s.app.Context().Err() != nil {
			return
		}
		event.Cancel()
		screen.Hide()
		s.publishVisibility(false)
	})
 // Window geometry is persistent only for the Sala role.
 if bounds!=nil && bounds.valid(){screen.SetPosition(bounds.X,bounds.Y)}else{screen.Center()}
 // Wails native move/resize events are already debounced; coalesce disk writes further.
 remember:=func(event *application.WindowEvent) {
   x,y:=screen.Position()
   w,h:=screen.Size()
   next:=ProjectionBounds{X:x,Y:y,Width:w,Height:h}
   if !next.valid(){return}
   s.geometryMu.Lock()
   if s.geometryTimer!=nil{s.geometryTimer.Stop()}
   s.geometryTimer=time.AfterFunc(650*time.Millisecond,func(){
     if err:=(&ConfigService{}).SaveProjectionBounds(next);err!=nil{fmt.Println("Projection geometry:",err)}
   })
   s.geometryMu.Unlock()
 }
 screen.OnWindowEvent(events.Common.WindowDidMove,remember)
 screen.OnWindowEvent(events.Common.WindowDidResize,remember)
	screen.Show()
	s.publishVisibility(true)
}

// Toggle shows/hides the same projection window, keeping its stream and selection.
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

// publishVisibility keeps the main button in sync with native window actions.
func (s *ProjectionService) publishVisibility(visible bool) {
	s.app.Event.Emit("sadit:projection:visibility", map[string]bool{"visible": visible})
}

// SetTitlebarHidden changes the existing native frame without recreating the view.
func (s *ProjectionService) SetTitlebarHidden(hidden bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.hideTitlebar = hidden
	if screen, ok := s.app.Window.GetByName("projection"); ok {
		screen.SetFrameless(hidden)
        if err:=setProjectionDWMBorder(screen,hidden);err!=nil {fmt.Println("DWM projection border:",err)}
		screen.ExecJS(fmt.Sprintf("document.documentElement.classList.toggle('frameless', %t)", hidden))
	}
}

// SetAlwaysOnTop updates the native stacking order without recreating the WebView.
func (s *ProjectionService) SetAlwaysOnTop(enabled bool) {
 s.mu.Lock()
 defer s.mu.Unlock()
 s.alwaysOnTop = enabled
 if w,ok:=s.app.Window.GetByName("projection");ok { w.SetAlwaysOnTop(enabled) }
}

// IsTitlebarHidden supplies the drag handle state when the projection page loads.
func (s *ProjectionService) IsTitlebarHidden() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.hideTitlebar
}

// SubtitleTransparency returns the saved transparency percentage for textual
// subtitles only; the streamed-video projection is not affected.
func (*ProjectionService) SubtitleTransparency() int {
 p:=defaultPreferences()
 if err:=readJSON("preferences.json",&p);err!=nil{return 0}
 return p.Room.SubtitleTransparency
}

// SaveSubtitleTransparency persists the slider without replacing other preferences.
func (*ProjectionService) SaveSubtitleTransparency(value int) error {
 if value<0 || value>100{return fmt.Errorf("trasparenza non valida: %d",value)}
 preferencesFileMu.Lock()
 defer preferencesFileMu.Unlock()
 p:=defaultPreferences()
 if err:=readJSON("preferences.json",&p);err!=nil{return err}
 p.Room.SubtitleTransparency=value
 return saveJSON("preferences.json",p)
}

// ApplyCrop keeps the original window size for Restore, then fits the selection.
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
	// Wails sizes include the titlebar/borders; the selection uses content pixels.
	screen.SetSize(max(160, width+max(0, windowWidth-viewportWidth)),
		max(60, height+max(0, windowHeight-viewportHeight)))
	return nil
}

// Restore returns to the size that preceded the crop, keeping the window independent.
func (s *ProjectionService) Restore() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if screen, ok := s.app.Window.GetByName("projection"); ok && s.cropped {
		screen.SetSize(s.restoreWidth, s.restoreHeight)
	}
	s.cropped = false
}

// FlushGeometry persists the latest bounds on shutdown, even during the debounce interval.
func (s *ProjectionService) FlushGeometry() {
 screen,ok:=s.app.Window.GetByName("projection")
 if !ok{return}
 s.geometryMu.Lock()
 if s.geometryTimer!=nil{s.geometryTimer.Stop();s.geometryTimer=nil}
 s.geometryMu.Unlock()
 x,y:=screen.Position()
 w,h:=screen.Size()
 b:=ProjectionBounds{X:x,Y:y,Width:w,Height:h}
 if b.valid() {if err:=(&ConfigService{}).SaveProjectionBounds(b);err!=nil{fmt.Println("Projection geometry:",err)}}
}
