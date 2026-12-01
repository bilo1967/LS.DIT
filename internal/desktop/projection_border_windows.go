//go:build windows

package desktop

import (
	"fmt"
	"syscall"
	"unsafe"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// setProjectionDWMBorder hides the DWM-painted border in frameless mode.
// The validated Windows 11 combination keeps WS_THICKFRAME intact for resizing.
func setProjectionDWMBorder(window application.Window, hidden bool) error {
	if window == nil || window.NativeWindow() == nil {
		return nil
	}
	const dwmBorderColor = 34 // DWMWA_BORDER_COLOR (Windows 11)
	const colorDefault = uint32(0xFFFFFFFF)
	const colorNone = uint32(0xFFFFFFFE)
	colour := colorDefault
	if hidden {
		colour = colorNone
	}
	proc := syscall.NewLazyDLL("dwmapi.dll").NewProc("DwmSetWindowAttribute")
	result, _, _ := proc.Call(
		uintptr(window.NativeWindow()), dwmBorderColor,
		uintptr(unsafe.Pointer(&colour)), unsafe.Sizeof(colour),
	)
	if int32(result) != 0 {
		return fmt.Errorf("DwmSetWindowAttribute(DWMWA_BORDER_COLOR): HRESULT 0x%08x", uint32(result))
	}
	return nil
}
