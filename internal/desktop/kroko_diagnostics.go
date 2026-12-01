package desktop

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/bilo1967/LS.DIT/internal/portable"
)

// KrokoDiagnosticsService optionally records exact ASR and outgoing subtitle
// packets. It never records audio and never creates the opt-in debug directory.
type KrokoDiagnosticsService struct {
	store *portable.Store
	mu    sync.Mutex
}

// record appends one JSON object per line, preserving recognizer whitespace.
func (s *KrokoDiagnosticsService) record(kind string, payload any) error {
	dir, enabled, err := s.store.ExistingDirectory("debug")
	if err != nil || !enabled {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	file, err := os.OpenFile(filepath.Join(dir, "kroko-debug.jsonl"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	defer file.Close()
	record := map[string]any{
		"timestamp": time.Now().Format(time.RFC3339Nano),
		"kind":      kind,
		"payload":   payload,
	}
	data, err := json.Marshal(record)
	if err != nil {
		return err
	}
	if _, err = file.Write(append(data, '\n')); err != nil {
		return fmt.Errorf("write Kroko diagnostics: %w", err)
	}
	return nil
}

// RecordTransmission records the packet given to PeerJS. Disabled diagnostics
// return before parsing cumulative transcripts, avoiding work on the normal path.
func (s *KrokoDiagnosticsService) RecordTransmission(packet string) error {
	if _, enabled, err := s.store.ExistingDirectory("debug"); err != nil || !enabled {
		return err
	}
	if len(packet) > 300000 {
		return errors.New("subtitle diagnostic packet too large")
	}
	var value any
	if err := json.Unmarshal([]byte(packet), &value); err != nil {
		return err
	}
	return s.record("outgoing", value)
}

// finalSegmentLine escapes embedded newlines while preserving significant spaces.
func finalSegmentLine(raw string) string {
	return strings.NewReplacer("\\", "\\\\", "\r", "\\r", "\n", "\\n").Replace(raw) + "\n"
}

// finalSegment stores the recognizer result before voice commands or formatting.
func (s *KrokoDiagnosticsService) finalSegment(raw string) error {
	dir, enabled, err := s.store.ExistingDirectory("debug")
	if err != nil || !enabled {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return writeKrokoFinalSegment(dir, raw)
}

// writeKrokoFinalSegment appends a result only while the chosen directory exists.
func writeKrokoFinalSegment(dir, raw string) error {
	info, err := os.Stat(dir)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	if !info.IsDir() {
		return errors.New("debug path is not a directory")
	}
	file, err := os.OpenFile(filepath.Join(dir, "kroko-final-segments.txt"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	defer file.Close()
	_, err = file.WriteString(finalSegmentLine(raw))
	return err
}
