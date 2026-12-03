package desktop

import (
	"errors"
	"fmt"
	"os"
	"slices"
	"strings"

	"github.com/bilo1967/LS.DIT/internal/portable"
)

// VoiceCommand stores a spoken trigger and its replacement as {t, r}.
// Both fields are persisted verbatim, including leading/trailing whitespace.
type VoiceCommand struct {
	Trigger     string `json:"t"`
	Replacement string `json:"r"`
}

// VoiceCommandsService handles an independently editable voice-commands.json file.
type VoiceCommandsService struct{ store *portable.Store }

// defaultVoiceCommands provides the supported Italian dictation replacements.
func defaultVoiceCommands() []VoiceCommand {
	return []VoiceCommand{
		{"a capo", "\n"}, {"altra riga", "\n"}, {"altro paragrafo", "\n\n"},
		{"lettera maiuscola", "#M"}, {"punto fermo", ". "},
		{"punto e virgola", "; "}, {"virgola", ", "}, {"due punti", ": "},
		{"parentesi aperta", "("}, {"parentesi chiusa", ")"},
		{"trattino", " - "}, {"percento", "% "},
		{"virgolette apri", " “"}, {"virgolette chiudi", "”"},
		{"punto esclamativo", "! "}, {"punto interrogativo", "? "},
		{"sbarretta", " / "}, {"sbarretta inversa", " \\ "},
		{"segno più", " + "}, {"a commerciale", "@"},
		{"e commerciale", "&"}, {"puntini di sospensione", "…"},
		{"pulisci sottotitoli", "%CLS%"}, {"sospendi invio", "%PAUSE%"}, {"riprendi invio", "%RESUME%"},
	}
}

// validateVoiceCommands bounds editable expressions without trimming replacements.
func validateVoiceCommands(list []VoiceCommand) error {
	if len(list) > 300 {
		return errors.New("troppi comandi vocali (massimo 300)")
	}
	for i, item := range list {
		if strings.TrimSpace(item.Trigger) == "" {
			return fmt.Errorf("comando %d: espressione vuota", i+1)
		}
		if len(item.Trigger) > 160 || len(item.Replacement) > 300 {
			return fmt.Errorf("comando %d troppo lungo", i+1)
		}
	}
	return nil
}

// upgradeLegacyQuoteCommands updates only untouched defaults and preserves user edits.
func upgradeLegacyQuoteCommands(items []VoiceCommand) {
	for i := range items {
		switch {
		case items[i].Trigger == "virgolette apri" && items[i].Replacement == " \"":
			items[i].Replacement = " “"
		case items[i].Trigger == "virgolette chiudi" && items[i].Replacement == "\" ":
			items[i].Replacement = "”"
		}
	}
}

// Load preserves replacement whitespace and validates hand-edited commands.
func (s *VoiceCommandsService) Load() ([]VoiceCommand, error) {
	var items []VoiceCommand
	err := s.store.ReadJSON("voice-commands.json", &items)
	if errors.Is(err, os.ErrNotExist) {
		return defaultVoiceCommands(), nil
	}
	if err != nil {
		return nil, err
	}
	if items == nil {
		return nil, errors.New("voice-commands.json deve contenere un array JSON")
	}
	if err := validateVoiceCommands(items); err != nil {
		return nil, err
	}
	upgradeLegacyQuoteCommands(items)
	// Upgrade only the untouched original dictionary. Custom dictionaries,
	// including intentionally empty lists, remain under the user\'s control.
	defaults := defaultVoiceCommands()
	if slices.Equal(items, defaults[:len(defaults)-3]) {
		if err := s.Save(defaults); err != nil {
			return nil, err
		}
		return defaults, nil
	}
	return items, nil
}

// Save persists the validated commands independently of other preferences.
func (s *VoiceCommandsService) Save(items []VoiceCommand) error {
	if items == nil {
		items = []VoiceCommand{}
	}
	if err := validateVoiceCommands(items); err != nil {
		return err
	}
	return s.store.SaveJSON("voice-commands.json", items)
}
