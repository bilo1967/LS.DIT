package desktop

import (
	"encoding/json"
	"errors"
	"os"

	"github.com/bilo1967/LS.DIT/internal/portable"
	"path/filepath"
	"strings"
	"testing"
)

func TestFinalSegmentLinePreservesWhitespace(t *testing.T) {
	cases := []struct{ raw, want string }{
		{"  virgola a capo,  ", "  virgola a capo,  \n"},
		{", che", ", che\n"},
		{"invent", "invent\n"},
		{"ò ", "ò \n"},
		{"linea\nnuova", "linea\\nnuova\n"},
		{"a\\b", "a\\\\b\n"},
	}
	for _, c := range cases {
		if got := finalSegmentLine(c.raw); got != c.want {
			t.Errorf("raw %q: got %q, want %q", c.raw, got, c.want)
		}
	}
}

func TestFinalSegmentFileAppendsOneLinePerResult(t *testing.T) {
	dir := t.TempDir()
	inputs := []string{" invent", "ò", ", a capo, "}
	for _, raw := range inputs {
		if err := writeKrokoFinalSegment(dir, raw); err != nil {
			t.Fatal(err)
		}
	}
	data, err := os.ReadFile(filepath.Join(dir, "kroko-final-segments.txt"))
	if err != nil {
		t.Fatal(err)
	}
	if got, want := string(data), strings.Join(inputs, "\n")+"\n"; got != want {
		t.Fatalf("got %q want %q", got, want)
	}
}

func TestDebugDirectoryIsNotCreated(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "absent")
	if err := writeKrokoFinalSegment(dir, "test"); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Fatalf("unexpected directory creation: %v", err)
	}
}

func TestDisabledDiagnosticsDoNotCreateOutputOrValidatePackets(t *testing.T) {
	store := portable.New(t.TempDir())
	diagnostics := &KrokoDiagnosticsService{store: store}
	for _, packet := range []string{`{"type":"transcript"}`, "{", strings.Repeat("x", 300001)} {
		if err := diagnostics.RecordTransmission(packet); err != nil {
			t.Fatalf("disabled diagnostics rejected a packet: %v", err)
		}
	}
	if err := diagnostics.record("asr-final", map[string]any{"raw": " preserved "}); err != nil {
		t.Fatal(err)
	}
	if err := diagnostics.finalSegment(" preserved "); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(store.BaseDir(), "debug")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("diagnostics created debug/: %v", err)
	}
}

func TestEnabledDiagnosticsPreservePacketWhitespace(t *testing.T) {
	store := portable.New(t.TempDir())
	dir := filepath.Join(store.BaseDir(), "debug")
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	diagnostics := &KrokoDiagnosticsService{store: store}
	packet := `{"type":"transcript","payload":{"final":" a \n b ","revision":2}}`
	if err := diagnostics.RecordTransmission(packet); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(filepath.Join(dir, "kroko-debug.jsonl"))
	if err != nil {
		t.Fatal(err)
	}
	var record struct {
		Kind    string `json:"kind"`
		Payload struct {
			Type    string `json:"type"`
			Payload struct {
				Final    string `json:"final"`
				Revision int    `json:"revision"`
			} `json:"payload"`
		} `json:"payload"`
	}
	if err := json.Unmarshal(data, &record); err != nil {
		t.Fatal(err)
	}
	if record.Kind != "outgoing" || record.Payload.Type != "transcript" || record.Payload.Payload.Final != " a \n b " || record.Payload.Payload.Revision != 2 {
		t.Fatalf("diagnostic packet changed: %#v", record)
	}
	if strings.Count(string(data), "\n") != 1 {
		t.Fatalf("diagnostics did not write one JSON object per line: %q", data)
	}
	if err := diagnostics.RecordTransmission(strings.Repeat("x", 300001)); err == nil {
		t.Fatal("enabled diagnostics accepted an oversized packet")
	}
}
