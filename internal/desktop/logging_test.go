package desktop

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/bilo1967/LS.DIT/internal/portable"
)

func TestLogOutputRequiresExistingDirectory(t *testing.T) {
	store := portable.New(t.TempDir())
	logger := &LogService{store: store}
	t.Cleanup(func() { _ = logger.ServiceShutdown() })
	if err := logger.StartSession("interpreter"); err != nil {
		t.Fatal(err)
	}
	if err := logger.AppendLog("test", "technical", "info"); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(store.BaseDir(), "logs")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("logger enabled file output implicitly: %v", err)
	}
	if logger.file != nil {
		t.Fatal("disabled logger opened a file")
	}
}

func TestLogSessionsAreUniqueAndCloseOnShutdown(t *testing.T) {
	store := portable.New(t.TempDir())
	dir := filepath.Join(store.BaseDir(), "logs")
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	logger := &LogService{store: store}
	t.Cleanup(func() { _ = logger.ServiceShutdown() })
	if err := logger.StartSession("interpreter"); err != nil {
		t.Fatal(err)
	}
	stamp := logger.session
	if err := logger.AppendLog("prima\nriga", "dettaglio\r\ncompleto", "info\nextra"); err != nil {
		t.Fatal(err)
	}
	firstHandle := logger.file
	firstPath := firstHandle.Name()
	if err := logger.StartSession("interpreter"); err != nil {
		t.Fatal(err)
	}
	// Simulate two starts in the same second without relying on the wall clock.
	logger.session = stamp
	if err := logger.AppendLog("seconda sessione", "", "info"); err != nil {
		t.Fatal(err)
	}
	secondHandle := logger.file
	secondPath := secondHandle.Name()
	if firstPath == secondPath {
		t.Fatal("second session overwrote the first log")
	}
	if _, err := firstHandle.Stat(); !errors.Is(err, os.ErrClosed) {
		t.Fatalf("rotated session handle was not closed: %v", err)
	}
	if err := logger.ServiceShutdown(); err != nil {
		t.Fatal(err)
	}
	if _, err := secondHandle.Stat(); !errors.Is(err, os.ErrClosed) {
		t.Fatalf("shutdown retained the current log handle: %v", err)
	}
	first, err := os.ReadFile(firstPath)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Count(string(first), "\n") != 1 || !strings.Contains(string(first), `[info\nextra] prima\nriga | dettaglio\r\ncompleto`) {
		t.Fatalf("record did not remain on one line: %q", first)
	}
	second, err := os.ReadFile(secondPath)
	if err != nil || !strings.Contains(string(second), "seconda sessione") {
		t.Fatalf("second session missing: %q, %v", second, err)
	}
	if err := logger.AppendLog("after shutdown", "", "info"); err != nil {
		t.Fatal(err)
	}
	unchanged, err := os.ReadFile(secondPath)
	if err != nil || string(unchanged) != string(second) {
		t.Fatalf("logger wrote after shutdown: %q, %v", unchanged, err)
	}
}
