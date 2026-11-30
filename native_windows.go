//go:build windows

package main

import (
 "fmt"
 "syscall"

 "github.com/wailsapp/wails/v3/pkg/application"
)

// This is intentionally a Win32 test, not a supported Wails window option.
const (
 wsCaption = uintptr(0x00C00000)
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
