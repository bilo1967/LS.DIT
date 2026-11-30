//go:build windows

package main

import (
 "fmt"
 "syscall"
 "unsafe"

 "github.com/wailsapp/wails/v3/pkg/application"
)

// This is intentionally a Win32 test, not a supported Wails window option.
const (
 wsCaption = uintptr(0x00C00000)
 wsThickFrame = uintptr(0x00040000)
 gwlStyle = uintptr(^uintptr(15)) // -16 (GWL_STYLE)
 swpNoSize = uintptr(0x0001)
 swpNoMove = uintptr(0x0002)
 swpNoZOrder = uintptr(0x0004)
 swpNoActivate = uintptr(0x0010)
 swpFrameChanged = uintptr(0x0020)
)
var (
 user32 = syscall.NewLazyDLL("user32.dll")
 getWindowLongPtr = user32.NewProc("GetWindowLongPtrW")
 setWindowLongPtr = user32.NewProc("SetWindowLongPtrW")
 setWindowPos = user32.NewProc("SetWindowPos")
 dwmapi = syscall.NewLazyDLL("dwmapi.dll")
 dwmSetWindowAttribute = dwmapi.NewProc("DwmSetWindowAttribute")
)

// nativeSetCaption removes WS_CAPTION only. It deliberately leaves the
// Wails Frameless option unchanged, to isolate the Windows compositor effect.
func nativeSetCaption(w application.Window, show bool) error {
 if w==nil || w.NativeWindow()==nil {return fmt.Errorf("native HWND unavailable")}
 hwnd:=uintptr(w.NativeWindow())
 style,_,err:=getWindowLongPtr.Call(hwnd,gwlStyle)
 if style==0 && err!=syscall.Errno(0) {return fmt.Errorf("GetWindowLongPtrW: %w",err)}
 next:=style &^ wsCaption
 if show {next=style|wsCaption}
 if next==style{return nil}
 old,_,err:=setWindowLongPtr.Call(hwnd,gwlStyle,next)
 if old==0 && err!=syscall.Errno(0) {return fmt.Errorf("SetWindowLongPtrW: %w",err)}
 ok,_,err:=setWindowPos.Call(hwnd,0,0,0,0,0,swpNoSize|swpNoMove|swpNoZOrder|swpNoActivate|swpFrameChanged)
 if ok==0 {return fmt.Errorf("SetWindowPos: %w",err)}
 return nil
}

// DWM decoration attributes are supported starting with Windows 11 22000.
// Neither changes WS_THICKFRAME, the non-client layout or WebView2 hosting.
func nativeSetDecorations(w application.Window,squareCorners,hideBorder bool) error {
 if w==nil || w.NativeWindow()==nil{return fmt.Errorf("native HWND unavailable")}
 hwnd:=uintptr(w.NativeWindow())
 // DWMWA_WINDOW_CORNER_PREFERENCE=33; DWMWCP_DONOTROUND=1.
 var preference uint32
 if squareCorners {preference=1}
 if err:=setDWMUint32(hwnd,33,preference);err!=nil{return err}
 // DWMWA_BORDER_COLOR=34; DWMWA_COLOR_NONE=0xFFFFFFFE.
 border:=uint32(0xFFFFFFFF)
 if hideBorder {border=0xFFFFFFFE}
 return setDWMUint32(hwnd,34,border)
}

func setDWMUint32(hwnd uintptr,attribute uintptr,value uint32) error {
 result,_,_:=dwmSetWindowAttribute.Call(hwnd,attribute,uintptr(unsafe.Pointer(&value)),unsafe.Sizeof(value))
 if int32(result)!=0{return fmt.Errorf("DwmSetWindowAttribute(%d): HRESULT 0x%08x",attribute,uint32(result))}
 return nil
}

// nativeSetResizeFrame toggles only WS_THICKFRAME (WS_SIZEBOX).
// Removing it may disable Windows edge resize; the HTML grip can be tested
// separately to determine whether Wails can still initiate resizing.
func nativeSetResizeFrame(w application.Window,enabled bool) error {
 if w==nil || w.NativeWindow()==nil{return fmt.Errorf("native HWND unavailable")}
 hwnd:=uintptr(w.NativeWindow())
 style,_,err:=getWindowLongPtr.Call(hwnd,gwlStyle)
 if style==0 && err!=syscall.Errno(0){return fmt.Errorf("GetWindowLongPtrW: %w",err)}
 next:=style &^ wsThickFrame
 if enabled {next=style|wsThickFrame}
 if next==style{return nil}
 previous,_,err:=setWindowLongPtr.Call(hwnd,gwlStyle,next)
 if previous==0 && err!=syscall.Errno(0){return fmt.Errorf("SetWindowLongPtrW: %w",err)}
 ok,_,err:=setWindowPos.Call(hwnd,0,0,0,0,0,swpNoSize|swpNoMove|swpNoZOrder|swpNoActivate|swpFrameChanged)
 if ok==0{return fmt.Errorf("SetWindowPos: %w",err)}
 return nil
}
