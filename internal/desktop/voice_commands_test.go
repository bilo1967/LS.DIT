package desktop

import (
	"bytes"
	"reflect"
	"testing"
)

func TestDITTafonoDefaultVoiceCommands(t *testing.T) {
	commands := defaultVoiceCommands()
	if len(commands) != 25 {
		t.Fatalf("expected 25 default commands, got %d", len(commands))
	}
	if commands[0].Trigger != "a capo" || commands[0].Replacement != "\n" {
		t.Fatal("first command does not preserve newline")
	}
	if commands[2].Replacement != "\n\n" {
		t.Fatal("paragraph replacement must be two newlines")
	}
	if err := validateVoiceCommands(commands); err != nil {
		t.Fatal(err)
	}
}

func TestDefaultCurlyQuotesAndLegacyUpdate(t *testing.T) {
	defaults := defaultVoiceCommands()
	var open, close string
	for _, item := range defaults {
		if item.Trigger == "virgolette apri" {
			open = item.Replacement
		}
		if item.Trigger == "virgolette chiudi" {
			close = item.Replacement
		}
	}
	if open != " “" || close != "”" {
		t.Fatalf("unexpected quotes: %q %q", open, close)
	}
	legacy := []VoiceCommand{
		{Trigger: "virgolette apri", Replacement: " \""},
		{Trigger: "virgolette chiudi", Replacement: "\" "},
		{Trigger: "virgolette apri", Replacement: "<<"},
	}
	upgradeLegacyQuoteCommands(legacy)
	if legacy[0].Replacement != " “" || legacy[1].Replacement != "”" || legacy[2].Replacement != "<<" {
		t.Fatalf("unexpected migration: %+v", legacy)
	}
}

func TestVoiceCommandEmptyListAndWhitespaceRoundTrip(t *testing.T) {
	config := newTestConfig(t)
	commands := &VoiceCommandsService{store: config.store}
	if err := commands.Save(nil); err != nil {
		t.Fatal(err)
	}
	empty, err := commands.Load()
	if err != nil || empty == nil || len(empty) != 0 {
		t.Fatalf("empty command list did not round-trip: %#v, %v", empty, err)
	}
	raw, err := config.store.ReadFile("voice-commands.json")
	if err != nil || !bytes.Equal(bytes.TrimSpace(raw), []byte("[]")) {
		t.Fatalf("saved null instead of an empty array: %q, %v", raw, err)
	}
	want := []VoiceCommand{{Trigger: "pausa personalizzata", Replacement: " \n “"}}
	if err := commands.Save(want); err != nil {
		t.Fatal(err)
	}
	got, err := commands.Load()
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("replacement whitespace changed: %#v, %v", got, err)
	}
}

func TestUpgradeUntouchedVoiceCommands(t *testing.T) {
	config := newTestConfig(t)
	service := &VoiceCommandsService{store: config.store}
	defaults := defaultVoiceCommands()
	if err := service.Save(defaults[:len(defaults)-3]); err != nil {
		t.Fatal(err)
	}
	got, err := service.Load()
	if err != nil || !reflect.DeepEqual(got, defaults) {
		t.Fatalf("untouched dictionary not upgraded: %v, %v", got, err)
	}
	var saved []VoiceCommand
	if err := config.store.ReadJSON("voice-commands.json", &saved); err != nil || !reflect.DeepEqual(saved, defaults) {
		t.Fatalf("upgrade not saved: %v, %v", saved, err)
	}
}
