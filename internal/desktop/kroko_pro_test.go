package desktop

import (
	"bytes"
	"errors"
	"os"
	"strings"
	"testing"
)

func TestProKeyLoadSaveAndBlankFieldAreConsistent(t *testing.T) {
	config := newTestConfig(t)
	if present, err := config.HasProKey(); err != nil || present {
		t.Fatalf("missing key reported present: %v, %v", present, err)
	}
	if _, err := config.readProKey(); err == nil {
		t.Fatal("missing Pro key was accepted")
	}
	if err := config.SaveProKey(" \r\n "); err != nil {
		t.Fatal(err)
	}
	if _, err := config.store.ReadFile("kroko-pro.key"); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("blank field created a key file: %v", err)
	}
	want := strings.Repeat("aB3z", 16)
	if err := config.SaveProKey(" \r\n" + want + " \n"); err != nil {
		t.Fatal(err)
	}
	if present, err := config.HasProKey(); err != nil || !present {
		t.Fatalf("saved key not available: %v, %v", present, err)
	}
	if got, err := config.readProKey(); err != nil || got != want {
		t.Fatalf("key did not round-trip: %q, %v", got, err)
	}
	if err := config.SaveProKey(" "); err != nil {
		t.Fatal(err)
	}
	for _, invalid := range []string{"short", strings.Repeat("a", 63) + "!"} {
		if err := config.SaveProKey(invalid); err == nil {
			t.Fatal("invalid key was saved")
		}
	}
	raw, err := config.store.ReadFile("kroko-pro.key")
	if err != nil || !bytes.Equal(raw, []byte(want)) {
		t.Fatalf("blank/invalid edit replaced the key: %v", err)
	}
	if err := config.store.WriteFile("kroko-pro.key", []byte("\n"+want+"\r\n")); err != nil {
		t.Fatal(err)
	}
	if present, err := config.HasProKey(); err != nil || !present {
		t.Fatalf("hand-edited surrounding whitespace rejected: %v, %v", present, err)
	}
	if got, err := config.readProKey(); err != nil || got != want {
		t.Fatalf("persisted whitespace was not trimmed: %v", err)
	}
	if err := config.store.WriteFile("kroko-pro.key", []byte(strings.Repeat("?", 64))); err != nil {
		t.Fatal(err)
	}
	if present, err := config.HasProKey(); err != nil || present {
		t.Fatalf("invalid persisted key reported usable: %v, %v", present, err)
	}
	if _, err := config.readProKey(); err == nil {
		t.Fatal("recognizer accepted an invalid persisted key")
	}
}
