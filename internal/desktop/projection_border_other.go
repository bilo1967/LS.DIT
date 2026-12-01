//go:build !windows

package desktop

import "github.com/wailsapp/wails/v3/pkg/application"

// Non-Windows builds have no DWM border.
func setProjectionDWMBorder(window application.Window, hidden bool) error {
 return nil
}
