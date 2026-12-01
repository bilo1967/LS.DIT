package desktop

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/bilo1967/LS.DIT/internal/portable"
)

// FrontendDiagnosticsService persists unexpected JavaScript errors independently
// of the visual log. The debug folder is created on the first failure only.
type FrontendDiagnosticsService struct {
	store *portable.Store
	mu    sync.Mutex
}

// RecordError receives a bounded error report from the early browser bootstrap.
func (s *FrontendDiagnosticsService) RecordError(kind, message, source, stack string) error {
	if kind != "error" && kind != "rejection" && kind != "console" && kind != "startup" {
		return fmt.Errorf("unsupported JavaScript diagnostic kind: %q", kind)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	dir := filepath.Join(s.store.BaseDir(), "debug")
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	file, err := os.OpenFile(filepath.Join(dir, "js-errors.log"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	defer file.Close()
	line := fmt.Sprintf("%s [%s] %s | %s | %s\n",
		time.Now().Format(time.RFC3339Nano), kind, jsDiagnosticField(message),
		jsDiagnosticField(source), jsDiagnosticField(stack))
	_, err = file.WriteString(line)
	return err
}

// jsDiagnosticField keeps reports on one line and limits accidental log growth.
func jsDiagnosticField(value string) string {
	value = strings.NewReplacer("\r", "\\r", "\n", "\\n", "\t", "\\t").Replace(value)
	if len(value) > 16000 {
		value = value[:16000] + "...[truncated]"
	}
	return value
}
