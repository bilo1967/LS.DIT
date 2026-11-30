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
 NativeCaptionHidden bool `json:"nativeCaptionHidden"`
 CompositionHosting bool `json:"compositionHosting"`
 SquareCorners bool `json:"squareCorners"`
 HideDWMBorder bool `json:"hideDWMBorder"`
 KeepResizeFrame bool `json:"keepResizeFrame"`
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

func (s *TestService) projectionLocked() application.Window {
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
  Frameless:!s.state.Frame && !s.state.NativeCaptionHidden,
  AlwaysOnTop:true,
  BackgroundType:bg,
  BackgroundColour:colour,
  Windows:application.WindowsWindow{WebView2CompositionHosting:s.state.CompositionHosting},
 })
 window.SetPosition(x,y)
 if s.state.NativeCaptionHidden {if err:=nativeSetCaption(window,false);err!=nil {log.Println("Win32 caption:",err)}}
 if err:=nativeSetDecorations(window,s.state.SquareCorners,s.state.HideDWMBorder);err!=nil {log.Println("DWM decorations:",err)}
 if !s.state.KeepResizeFrame {if err:=nativeSetResizeFrame(window,false);err!=nil {log.Println("Win32 resize frame:",err)}}
 s.state.WindowID=name
 window.Show()
 s.emitLocked()
}

// SetFrame changes the actual native caption on the EXISTING window.
func (s *TestService) SetFrame(show bool) {
 s.mu.Lock();defer s.mu.Unlock()
 s.state.Frame=show
 s.state.HoverFrame=false
 wasNative:=s.state.NativeCaptionHidden
 s.state.NativeCaptionHidden=false
 if w:=s.projectionLocked();w!=nil{
  if wasNative {if err:=nativeSetCaption(w,true);err!=nil{log.Println("Win32 caption:",err)}}
  w.SetFrameless(!show)
  if !s.state.KeepResizeFrame {if err:=nativeSetResizeFrame(w,false);err!=nil{log.Println("Win32 resize frame:",err)}}
 }
 s.emitLocked()
}

// SetHoverFrame is intentionally experimental: toggles a real native caption
// as the mouse crosses the projection boundary.
func (s *TestService) SetHoverFrame(enabled bool) {
 s.mu.Lock();defer s.mu.Unlock()
 s.state.HoverFrame=enabled
 wasNative:=s.state.NativeCaptionHidden
 s.state.NativeCaptionHidden=false
 if w:=s.projectionLocked();w!=nil{
  if wasNative {if err:=nativeSetCaption(w,true);err!=nil{log.Println("Win32 caption:",err)}}
  w.SetFrameless(enabled || !s.state.Frame)
  if !s.state.KeepResizeFrame {if err:=nativeSetResizeFrame(w,false);err!=nil{log.Println("Win32 resize frame:",err)}}
 }
 s.emitLocked()
}

func (s *TestService) HoverFrame(over bool) {
 s.mu.Lock();defer s.mu.Unlock()
 if !s.state.HoverFrame{return}
 if w:=s.projectionLocked();w!=nil{w.SetFrameless(!over)}
}

// SetNativeCaptionHidden tests changing only WS_CAPTION while keeping Wails
// Frameless=false and the existing WebView2 composition controller.
func (s *TestService) SetNativeCaptionHidden(hide bool) error {
 s.mu.Lock();defer s.mu.Unlock()
 w:=s.projectionLocked()
 if w==nil{return fmt.Errorf("projection window unavailable")}
 // Restore the standard Wails client layout first; no more hover toggling.
 if !s.state.Frame || s.state.HoverFrame || s.state.NativeCaptionHidden {
  if s.state.NativeCaptionHidden {if err:=nativeSetCaption(w,true);err!=nil{return err}}
  w.SetFrameless(false)
  if !s.state.KeepResizeFrame {if err:=nativeSetResizeFrame(w,false);err!=nil{return err}}
 }
 if hide {if err:=nativeSetCaption(w,false);err!=nil{return err}}
 s.state.Frame=true
 s.state.HoverFrame=false
 s.state.NativeCaptionHidden=hide
 s.emitLocked()
 return nil
}

// SetResizeFrame isolates WS_THICKFRAME (the native resizable border).
// Unlike Frameless, this changes no caption or Wails layout preference.
func (s *TestService) SetResizeFrame(enabled bool) error {
 s.mu.Lock();defer s.mu.Unlock()
 if err:=nativeSetResizeFrame(s.projectionLocked(),enabled);err!=nil{return err}
 s.state.KeepResizeFrame=enabled
 s.emitLocked()
 return nil
}

// SetDecorations controls DWM-drawn rounded corners and border independently
// of WS_CAPTION, without recreating the WebView2 window.
func (s *TestService) SetDecorations(squareCorners,hideBorder bool) error {
 s.mu.Lock();defer s.mu.Unlock()
 if err:=nativeSetDecorations(s.projectionLocked(),squareCorners,hideBorder);err!=nil{return err}
 s.state.SquareCorners= squareCorners
 s.state.HideDWMBorder=hideBorder
 s.emitLocked()
 return nil
}

// SetCompositionHosting rebuilds the WebView using alternative Win32
// DirectComposition hosting. This may behave differently on the same PC.
func (s *TestService) SetCompositionHosting(enabled bool) {
 s.mu.Lock();defer s.mu.Unlock()
 s.state.CompositionHosting=enabled
 s.makeProjectionLocked()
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
  Frame:true,Backdrop:"transparent",Opacity:0,KeepResizeFrame:true,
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
