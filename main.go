package main

import (
 "embed"
 "fmt"
 "io/fs"
 "log"
 "sync"

 "github.com/wailsapp/wails/v3/pkg/application"
)

// This is a deliberately standalone Wails experiment, not the LS.DIT app.
// No config, ASR, signaling, or portable assets are needed.

//go:embed web/*
var assets embed.FS

type TestState struct {
 Frame bool `json:"frame"`
 HoverFrame bool `json:"hoverFrame"`
 Backdrop string `json:"backdrop"`
 Opacity int `json:"opacity"`
 WindowID string `json:"windowId"`
}

type TestService struct {
 app *application.App
 mu sync.Mutex
 state TestState
 sequence int
}

// GetState is also used by a newly recreated projection WebView.
func (s *TestService) GetState() TestState {
 s.mu.Lock()
 defer s.mu.Unlock()
 return s.state
}

func (s *TestService) emitLocked() {
 s.app.Event.Emit("test:state", s.state)
}

func (s *TestService) projectionLocked() *application.WebviewWindow {
 if s.state.WindowID=="" {return nil}
 w,ok:=s.app.Window.GetByName(s.state.WindowID)
 if !ok{return nil}
 return w
}

func (s *TestService) makeProjectionLocked() {
 old:=s.projectionLocked()
 x,y,width,height:=120,170,820,220
 if old!=nil {
  x,y=old.Position()
  width,height=old.Size()
  old.Close()
 }
 s.sequence++
 name:=fmt.Sprintf("projection-%d",s.sequence)
 bg:=application.BackgroundTypeTransparent
 switch s.state.Backdrop {
 case "solid":bg=application.BackgroundTypeSolid
 case "translucent":bg=application.BackgroundTypeTranslucent
 }
 colour:=application.NewRGBA(0,0,0,0)
 if s.state.Backdrop=="solid"{colour=application.NewRGBA(14,20,32,255)}
 window:=s.app.Window.NewWithOptions(application.WebviewWindowOptions{
  Name:name,
  Title:"Test proiezione - LS.DIT",
  URL:"http://wails.localhost/projection.html",
  Width:width,Height:height,
  MinWidth:300,MinHeight:90,
  Frameless:!s.state.Frame,
  AlwaysOnTop:true,
  BackgroundType:bg,
  BackgroundColour:colour,
 })
 window.SetPosition(x,y)
 s.state.WindowID=name
 window.Show()
 s.emitLocked()
}

// SetFrame changes the actual native caption on the EXISTING window.
func (s *TestService) SetFrame(show bool) {
 s.mu.Lock();defer s.mu.Unlock()
 s.state.Frame=show
 s.state.HoverFrame=false
 if w:=s.projectionLocked();w!=nil{w.SetFrameless(!show)}
 s.emitLocked()
}

// SetHoverFrame is intentionally experimental: toggles a real native caption
// as the mouse crosses the projection boundary.
func (s *TestService) SetHoverFrame(enabled bool) {
 s.mu.Lock();defer s.mu.Unlock()
 s.state.HoverFrame=enabled
 if w:=s.projectionLocked();w!=nil{w.SetFrameless(enabled || !s.state.Frame)}
 s.emitLocked()
}

func (s *TestService) HoverFrame(over bool) {
 s.mu.Lock();defer s.mu.Unlock()
 if !s.state.HoverFrame{return}
 if w:=s.projectionLocked();w!=nil{w.SetFrameless(!over)}
}

// SetBackdrop recreates the native window to distinguish Windows composition
// changes from CSS-only transparency. Runtime switching does not exist as a
// documented Wails v3 WebviewWindow operation.
func (s *TestService) SetBackdrop(mode string) error {
 if mode!="solid" && mode!="transparent" && mode!="translucent"{
  return fmt.Errorf("invalid native background: %s",mode)
 }
 s.mu.Lock();defer s.mu.Unlock()
 s.state.Backdrop=mode
 s.makeProjectionLocked()
 return nil
}

// SetOpacity only changes the HTML substrate; native backdrop stays untouched.
func (s *TestService) SetOpacity(percent int) error {
 if percent<0 || percent>100{return fmt.Errorf("invalid opacity")}
 s.mu.Lock();defer s.mu.Unlock()
 s.state.Opacity=percent
 s.emitLocked()
 return nil
}

func (s *TestService) Recreate() {
 s.mu.Lock();defer s.mu.Unlock()
 s.makeProjectionLocked()
}

func main(){
 content,err:=fs.Sub(assets,"web")
 if err!=nil{log.Fatal(err)}
 app:=application.New(application.Options{
  Name:"LS.DIT - Transparency Test",
  Assets:application.AssetOptions{Handler:application.AssetFileServerFS(content)},
 })
 svc:=&TestService{app:app,state:TestState{
  Frame:true,Backdrop:"transparent",Opacity:0,
 }}
 app.RegisterService(application.NewService(svc))
 panel:=app.Window.NewWithOptions(application.WebviewWindowOptions{
  Name:"controls",Title:"LS.DIT - Test trasparenza",URL:"http://wails.localhost/index.html",
  Width:620,Height:400,MinWidth:520,MinHeight:330,
 })
 panel.Center()
 panel.Show()
 svc.mu.Lock();svc.makeProjectionLocked();svc.mu.Unlock()
 if err:=app.Run();err!=nil{log.Fatal(err)}
}
