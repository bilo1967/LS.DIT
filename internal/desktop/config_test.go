package desktop

import (
	"bytes"
	"reflect"
	"testing"

	"github.com/bilo1967/LS.DIT/internal/kroko"
	"github.com/bilo1967/LS.DIT/internal/portable"
)

// newTestConfig creates an isolated portable installation without starting Wails.
func newTestConfig(t *testing.T) *ConfigService {
	t.Helper()
	store := portable.New(t.TempDir())
	if err := ensurePortableConfig(store); err != nil {
		t.Fatal(err)
	}
	return &ConfigService{store: store}
}

func TestPortableDefaultsLoadThroughServices(t *testing.T) {
	config := newTestConfig(t)
	prefs, err := config.LoadPreferences()
	if err != nil {
		t.Fatal(err)
	}
	if prefs.Common.Role != "interpreter" || prefs.Room.Projection != nil {
		t.Fatalf("unexpected initial preferences: %+v", prefs)
	}
	model, err := config.LoadKroko()
	if err != nil || !reflect.DeepEqual(model, kroko.DefaultConfig()) {
		t.Fatalf("unexpected Kroko defaults: %+v, %v", model, err)
	}
	signaling, err := config.LoadSignaling()
	if err != nil || !reflect.DeepEqual(signaling, defaultSignaling()) {
		t.Fatalf("unexpected network defaults: %+v, %v", signaling, err)
	}
	commands, err := (&VoiceCommandsService{store: config.store}).Load()
	if err != nil || !reflect.DeepEqual(commands, defaultVoiceCommands()) {
		t.Fatalf("unexpected voice defaults: %+v, %v", commands, err)
	}
}

func TestPreferencesPreserveNativeProjectionUpdates(t *testing.T) {
	config := newTestConfig(t)
	stale, err := config.LoadPreferences()
	if err != nil {
		t.Fatal(err)
	}
	bounds := ProjectionBounds{X: -1920, Y: 60, Width: 960, Height: 240}
	if err := config.SaveProjectionBounds(bounds); err != nil {
		t.Fatal(err)
	}
	projection := &ProjectionService{config: config}
	if err := projection.SaveSubtitleTransparency(37); err != nil {
		t.Fatal(err)
	}
	stale.Common.Role = "room"
	stale.Room.InputDeviceID = "room-microphone"
	stale.Room.ProjectionAlwaysOnTop = true
	stale.Interpreter.OutputDeviceID = "headphones"
	if err := config.SavePreferences(stale); err != nil {
		t.Fatal(err)
	}
	got, err := config.LoadPreferences()
	if err != nil {
		t.Fatal(err)
	}
	if got.Room.Projection == nil || *got.Room.Projection != bounds || got.Room.SubtitleTransparency != 37 {
		t.Fatalf("settings save lost native state: %+v", got.Room)
	}
	if got.Common.Role != "room" || got.Room.InputDeviceID != "room-microphone" || !got.Room.ProjectionAlwaysOnTop || got.Interpreter.OutputDeviceID != "headphones" {
		t.Fatalf("settings save lost UI choices: %+v", got)
	}
	next := ProjectionBounds{X: 400, Y: 200, Width: 1280, Height: 300}
	if err := config.SaveProjectionBounds(next); err != nil {
		t.Fatal(err)
	}
	want := got
	want.Room.Projection = &next
	got, err = config.LoadPreferences()
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("geometry update replaced unrelated settings: %+v, %v", got, err)
	}
	if projection.SubtitleTransparency() != 37 {
		t.Fatal("projection did not read its persisted slider value")
	}
}

func TestMalformedPreferencesAreNeverOverwrittenByUpdates(t *testing.T) {
	config := newTestConfig(t)
	malformed := []byte(`{"common":{"role":"room"},`)
	if err := config.store.WriteFile("preferences.json", malformed); err != nil {
		t.Fatal(err)
	}
	updates := map[string]func() error{
		"settings":     func() error { return config.SavePreferences(defaultPreferences()) },
		"geometry":     func() error { return config.SaveProjectionBounds(ProjectionBounds{Width: 960, Height: 240}) },
		"transparency": func() error { return config.saveSubtitleTransparency(42) },
	}
	for name, update := range updates {
		t.Run(name, func(t *testing.T) {
			if err := update(); err == nil {
				t.Fatal("update accepted malformed preferences")
			}
			got, err := config.store.ReadFile("preferences.json")
			if err != nil || !bytes.Equal(got, malformed) {
				t.Fatalf("malformed settings were replaced: %q, %v", got, err)
			}
		})
	}
}

func TestHandEditedKrokoAndSignalingAreValidatedOnLoad(t *testing.T) {
	config := newTestConfig(t)
	cfg := kroko.DefaultConfig()
	cfg.Model = "128"
	if err := config.SaveKroko(cfg); err != nil {
		t.Fatal(err)
	}
	got, err := config.LoadKroko()
	if err != nil || got != cfg {
		t.Fatalf("model selection did not round-trip: %+v, %v", got, err)
	}
	cfg.Rule2MinTrailingSilence = -1
	if err := config.store.SaveJSON("kroko.json", cfg); err != nil {
		t.Fatal(err)
	}
	if _, err := config.LoadKroko(); err == nil {
		t.Fatal("accepted hand-edited negative endpoint timing")
	}
	network := defaultSignaling()
	network.Port = 0
	if err := config.store.SaveJSON("signaling.json", network); err != nil {
		t.Fatal(err)
	}
	if _, err := config.LoadSignaling(); err == nil {
		t.Fatal("accepted a hand-edited invalid PeerJS port")
	}
}

func TestProjectionBoundsValidation(t *testing.T) {
	for _, bounds := range []ProjectionBounds{{X: -200, Y: 30, Width: 960, Height: 240}, {Width: 160, Height: 60}} {
		if !bounds.valid() {
			t.Fatalf("valid bounds rejected: %+v", bounds)
		}
	}
	if (ProjectionBounds{Width: 20, Height: 20}).valid() {
		t.Fatal("invalid projection bounds accepted")
	}
}
