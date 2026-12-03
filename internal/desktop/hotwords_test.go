package desktop

import (
	"encoding/json"
	"math"
	"os"
	"reflect"
	"testing"

	"github.com/bilo1967/LS.DIT/internal/kroko"
	"github.com/bilo1967/LS.DIT/internal/portable"
)

func TestHotWordsPortableFilesAndEmptyList(t *testing.T) {
	service := &HotWordsService{store: portable.New(t.TempDir())}
	initial, err := service.Load()
	if err != nil || initial != kroko.DefaultHotWords() {
		t.Fatalf("unexpected defaults: %+v, %v", initial, err)
	}
	want := kroko.HotWords{Text: "Università di Bologna\nDIT", Boost: 2.5, Tokenization: "greedy"}
	state, err := service.Save(kroko.HotWords{Text: "\ufeffUniversità di Bologna\r\nDIT\r\n", Boost: 2.5})
	if err != nil || state.Active || state.Pending {
		t.Fatalf("saving started a recognition session: %+v, %v", state, err)
	}
	got, err := service.Load()
	if err != nil || got != want {
		t.Fatalf("portable data did not round-trip: %+v, %v", got, err)
	}
	list, err := service.store.ReadFile("hotwords-list.txt")
	if err != nil || string(list) != want.Text+"\n" {
		t.Fatalf("list is not plain UTF-8: %q, %v", list, err)
	}
	settings, err := service.store.ReadFile("hotwords.json")
	if err != nil {
		t.Fatal(err)
	}
	var saved map[string]any
	if err := json.Unmarshal(settings, &saved); err != nil || len(saved) != 2 || saved["boost"] != 2.5 || saved["tokenization"] != "greedy" {
		t.Fatalf("settings should contain the global bias and tokenization: %s, %v", settings, err)
	}
	want.Text = ""
	if _, err := service.Save(want); err != nil {
		t.Fatal(err)
	}
	got, err = service.Load()
	if err != nil || got != want {
		t.Fatalf("empty list did not persist: %+v, %v", got, err)
	}
}

func TestHotWordsChangesWaitForNextRecognition(t *testing.T) {
	service := &HotWordsService{store: portable.New(t.TempDir())}
	first := kroko.HotWords{Text: "Prima conferenza", Boost: 1.5}
	if _, err := service.Save(first); err != nil {
		t.Fatal(err)
	}
	service.begin("64", first)
	service.ready(kroko.HotWordsStatus{Model: "64", Mode: "loaded", Loaded: 1,
		Entries: []kroko.HotWordStatus{{Phrase: first.Text, Sequences: []string{"▁Prima ▁conferenza"}}}})
	next := kroko.HotWords{Text: "Seconda conferenza", Boost: 3}
	state, err := service.Save(next)
	if err != nil || !state.Active || !state.Pending || state.Status.Entries[0].Phrase != first.Text {
		t.Fatalf("save changed the active decoder report: %+v, %v", state, err)
	}
	// Clearing the editor also waits until restart and leaves the active report intact.
	next.Text = ""
	state, err = service.Save(next)
	if err != nil || !state.Active || !state.Pending || state.Status.Loaded != 1 {
		t.Fatalf("clear changed the running recognizer: %+v, %v", state, err)
	}
	service.end()
	state, err = service.Status()
	if err != nil || state.Active || state.Pending || state.Status.Mode != "loaded" {
		t.Fatalf("last-session diagnostics were lost or shown active: %+v, %v", state, err)
	}
	service.begin("128", next)
	service.ready(kroko.HotWordsStatus{Model: "128", Mode: "off"})
	state, err = service.Status()
	if err != nil || !state.Active || state.Pending || state.Status.Mode != "off" {
		t.Fatalf("next session did not use the empty list: %+v, %v", state, err)
	}
}

func TestHotWordsSnapshotSurvivesEditsWhileStarting(t *testing.T) {
	service := &HotWordsService{store: portable.New(t.TempDir())}
	words := kroko.HotWords{Text: "Università di Bologna", Boost: 1.5}
	if _, err := service.Save(words); err != nil {
		t.Fatal(err)
	}
	service.begin("64", words)
	words.Boost = 2
	if _, err := service.Save(words); err != nil {
		t.Fatal(err)
	}
	service.ready(kroko.HotWordsStatus{Model: "64", Mode: "loaded", Loaded: 2})
	state, err := service.Status()
	if err != nil || !state.Active || !state.Pending {
		t.Fatalf("startup claimed to apply a later save: %+v, %v", state, err)
	}
}

func TestHotWordsStatusDoesNotExposeMutableSlices(t *testing.T) {
	service := &HotWordsService{store: portable.New(t.TempDir())}
	service.ready(kroko.HotWordsStatus{Mode: "loaded", Entries: []kroko.HotWordStatus{{Phrase: "DIT", Sequences: []string{"▁DIT"}}}})
	first, err := service.Status()
	if err != nil {
		t.Fatal(err)
	}
	first.Status.Entries[0].Phrase = "changed"
	first.Status.Entries[0].Sequences[0] = "changed"
	second, err := service.Status()
	if err != nil || second.Status.Entries[0].Phrase != "DIT" || second.Status.Entries[0].Sequences[0] != "▁DIT" {
		t.Fatalf("callers changed the stored report: %+v, %v", second, err)
	}
}

func TestHotWordsSaveRollbackAndValidation(t *testing.T) {
	service := &HotWordsService{store: portable.New(t.TempDir())}
	original := kroko.HotWords{Text: "Lista precedente", Boost: 1.5, Tokenization: "greedy"}
	if _, err := service.Save(original); err != nil {
		t.Fatal(err)
	}
	for _, invalid := range []kroko.HotWords{
		{Text: "nuovo", Boost: 0},
		{Text: "nuovo", Boost: math.NaN()},
		{Text: "\x00", Boost: 1.5},
		{Text: "nuovo", Boost: 1.5, Tokenization: "unknown"},
	} {
		if _, err := service.Save(invalid); err == nil {
			t.Fatalf("invalid settings accepted: %+v", invalid)
		}
	}
	if got, err := service.Load(); err != nil || !reflect.DeepEqual(got, original) {
		t.Fatalf("validation modified saved files: %+v, %v", got, err)
	}
	settingsPath, err := service.store.ConfigPath("hotwords.json")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(settingsPath); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(settingsPath, 0700); err != nil {
		t.Fatal(err)
	}
	if _, err := service.Save(kroko.HotWords{Text: "Nuova lista", Boost: 4}); err == nil {
		t.Fatal("save unexpectedly replaced a directory")
	}
	list, err := service.store.ReadFile("hotwords-list.txt")
	if err != nil || string(list) != original.Text+"\n" {
		t.Fatalf("failed bias save did not restore the list: %q, %v", list, err)
	}
}

func TestHotWordsWhitespaceDoesNotRequireRestart(t *testing.T) {
	service := &HotWordsService{store: portable.New(t.TempDir())}
	words := kroko.HotWords{Text: "Università di Bologna\nDIT", Boost: 1.5}
	service.begin("64", words)
	words.Text = "  Università   di Bologna \r\n\r\n DIT \r\n"
	state, err := service.Save(words)
	if err != nil || state.Pending {
		t.Fatalf("equivalent spacing required restart: %+v, %v", state, err)
	}
}

func TestHotWordsLegacySettingsUseGreedy(t *testing.T) {
	service := &HotWordsService{store: portable.New(t.TempDir())}
	if err := service.store.WriteFile("hotwords.json", []byte(`{"boost":2}`)); err != nil {
		t.Fatal(err)
	}
	words, err := service.Load()
	if err != nil || words.Boost != 2 || words.Tokenization != "greedy" {
		t.Fatalf("legacy settings did not select greedy: %+v, %v", words, err)
	}
	// An omitted method and an explicit default are the same active configuration.
	service.begin("64", kroko.HotWords{Boost: 2})
	state, err := service.Save(words)
	if err != nil || state.Pending || state.Status.Tokenization != "greedy" {
		t.Fatalf("writing the default required a needless restart: %+v, %v", state, err)
	}
}

func TestHotWordsTokenizationChangesWaitForNextRecognition(t *testing.T) {
	service := &HotWordsService{store: portable.New(t.TempDir())}
	words := kroko.HotWords{Text: "Giuseppe", Boost: 1.5, Tokenization: "dynamic"}
	if _, err := service.Save(words); err != nil {
		t.Fatal(err)
	}
	loaded, err := service.Load()
	if err != nil || loaded != words {
		t.Fatalf("the previous method did not round-trip: %+v, %v", loaded, err)
	}
	service.begin("64", loaded)
	words.Tokenization = "greedy"
	state, err := service.Save(words)
	if err != nil || !state.Active || !state.Pending || state.Status.Tokenization != "dynamic" || state.Status.Mode != "starting" {
		t.Fatalf("saving a method changed the pending startup snapshot: %+v, %v", state, err)
	}
	service.ready(kroko.HotWordsStatus{Model: "64", Mode: "loaded", Tokenization: "dynamic", Loaded: 3})
	state, err = service.Status()
	if err != nil || !state.Pending || state.Status.Tokenization != "dynamic" || state.Status.Loaded != 3 {
		t.Fatalf("saved method was confused with the active report: %+v, %v", state, err)
	}
	service.end()
	loaded, err = service.Load()
	if err != nil {
		t.Fatal(err)
	}
	service.begin("64", loaded)
	state, err = service.Status()
	if err != nil || state.Pending || state.Status.Tokenization != "greedy" {
		t.Fatalf("next session did not pick the saved method: %+v, %v", state, err)
	}
}
