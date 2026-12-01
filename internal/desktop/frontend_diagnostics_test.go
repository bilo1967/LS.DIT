package desktop

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/bilo1967/LS.DIT/internal/portable"
)

// A JavaScript startup failure must be recoverable without a working UI.
func TestFrontendDiagnosticsCreatesDebugOnlyOnFailure(t *testing.T) {
	root := t.TempDir()
	service := &FrontendDiagnosticsService{store: portable.New(root)}
	path := filepath.Join(root, "debug", "js-errors.log")
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatalf("diagnostic file must not exist before a failure: %v", err)
	}
	if err := service.RecordError("error", "Cannot read property\nvalue", "app.js:51", "line1\nline2"); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	text := string(data)
	if !strings.Contains(text, "[error] Cannot read property\\nvalue | app.js:51 | line1\\nline2") {
		t.Fatalf("unexpected JavaScript diagnostic record: %q", text)
	}
	if err := service.RecordError("rejection", "unhandled promise", "app.js", ""); err != nil {
		t.Fatal(err)
	}
	if lines := strings.Count(stringMustRead(t, path), "\n"); lines != 2 {
		t.Fatalf("expected two records, got %d", lines)
	}
	if err := service.RecordError("invalid", "ignored", "", ""); err == nil {
		t.Fatal("invalid diagnostic kind accepted")
	}
}

// stringMustRead returns the diagnostic file after the first successful write.
func stringMustRead(t *testing.T, path string) string {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}
