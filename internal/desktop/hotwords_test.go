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
	if err != nil || !reflect.DeepEqual(initial, kroko.DefaultHotWords()) {
		t.Fatalf("unexpected defaults: %+v, %v", initial, err)
	}
	want := kroko.HotWords{Text: "Università di Bologna\nDIT", Boost: 2.5, Tokenization: "dynamic"}
	state, err := service.Save(kroko.HotWords{Text: "\ufeffUniversità di Bologna\r\nDIT\r\n", Boost: 2.5})
	if err != nil || state.Active || state.Pending {
		t.Fatalf("saving started a recognition session: %+v, %v", state, err)
	}
	got, err := service.Load()
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("portable data did not round-trip: %+v, %v", got, err)
	}
	settings, err := service.store.ReadFile("hotwords.json")
	if err != nil {
		t.Fatal(err)
	}
	var saved map[string]any
	if err := json.Unmarshal(settings, &saved); err != nil || len(saved) != 3 || saved["boost"] != 2.5 || saved["tokenization"] != "dynamic" || !reflect.DeepEqual(saved["entries"], []any{map[string]any{"text": "Università di Bologna"}, map[string]any{"text": "DIT"}}) {
		t.Fatalf("settings should contain the global bias and tokenization: %s, %v", settings, err)
	}
	want.Text = ""
	if _, err := service.Save(want); err != nil {
		t.Fatal(err)
	}
	got, err = service.Load()
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("empty list did not persist: %+v, %v", got, err)
	}
}

func TestHotWordsEntryBiasesRoundTripInJSON(t *testing.T) {
	service := &HotWordsService{store: portable.New(t.TempDir())}
	words := kroko.HotWords{
		Text:         "Unione Ciechi\nCechi\ncechi\nForlì\nInattiva\nDIT",
		Boost:        1.5,
		Tokenization: "dynamic",
		Biases: map[string]float64{
			" Unione   Ciechi ": 2,
			"Cechi":             -0.5,
			"cechi":             -0.4,
			"Forli\u0300":       -0.2,
			"Inattiva":          0,
			"Voce rimossa":      -1,
		},
	}
	state, err := service.Save(words)
	if err != nil || state.Active || state.Pending {
		t.Fatalf("saving entry biases changed the recognizer: %+v, %v", state, err)
	}
	want := words
	want.Biases = map[string]float64{"Unione Ciechi": 2, "Cechi": -0.5, "cechi": -0.4, "Forlì": -0.2, "Inattiva": 0}
	got, err := service.Load()
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("entry biases did not round-trip: %+v, %v", got, err)
	}
	settings, err := service.store.ReadFile("hotwords.json")
	if err != nil {
		t.Fatal(err)
	}
	var saved hotWordsFile
	if err := json.Unmarshal(settings, &saved); err != nil {
		t.Fatal(err)
	}
	if len(saved.Entries) != 6 || saved.Entries[4].Bias == nil || *saved.Entries[4].Bias != 0 || saved.Entries[5].Bias != nil {
		t.Fatalf("explicit zero and inherited bias must be distinct: %s", settings)
	}
	for _, entry := range saved.Entries {
		bias, exists := want.Biases[entry.Text]
		if exists != (entry.Bias != nil) || (exists && bias != *entry.Bias) {
			t.Fatalf("incorrect entry in JSON: %s", settings)
		}
	}
	words.Text = ""
	if _, err := service.Save(words); err != nil {
		t.Fatal(err)
	}
	got, err = service.Load()
	if err != nil || got.Text != "" || len(got.Biases) != 0 {
		t.Fatalf("clearing the list retained obsolete entry biases: %+v, %v", got, err)
	}
}

func TestHotWordsEntryBiasChangesWaitForRestartAndKeepTheSnapshot(t *testing.T) {
	service := &HotWordsService{store: portable.New(t.TempDir())}
	words := kroko.HotWords{Text: "Cechi", Boost: 1.5, Biases: map[string]float64{"Cechi": -0.5}}
	if _, err := service.Save(words); err != nil {
		t.Fatal(err)
	}
	service.begin("64", words)
	service.ready(kroko.HotWordsStatus{Model: "64", Mode: "loaded", Loaded: 1,
		Entries: []kroko.HotWordStatus{{Phrase: "Cechi", Score: -0.5, Sequences: []string{"▁Cechi"}}}})
	words.Biases["Cechi"] = -0.8
	state, err := service.Save(words)
	if err != nil || !state.Active || !state.Pending || state.Status.Entries[0].Score != -0.5 {
		t.Fatalf("saving a bias mutated the active snapshot: %+v, %v", state, err)
	}
	// Removing an override is also a decoder change: the word inherits the global.
	words.Biases = nil
	state, err = service.Save(words)
	if err != nil || !state.Pending {
		t.Fatalf("removing an override did not wait for restart: %+v, %v", state, err)
	}
	service.end()
	loaded, err := service.Load()
	if err != nil {
		t.Fatal(err)
	}
	service.begin("64", loaded)
	state, err = service.Status()
	if err != nil || state.Pending {
		t.Fatalf("new session did not take the saved biases: %+v, %v", state, err)
	}
}

func TestHotWordsEntryBiasValidationDoesNotOverwriteFiles(t *testing.T) {
	service := &HotWordsService{store: portable.New(t.TempDir())}
	original := kroko.HotWords{Text: "Cechi", Boost: 1.5, Tokenization: "greedy", Biases: map[string]float64{"Cechi": -0.5}}
	if _, err := service.Save(original); err != nil {
		t.Fatal(err)
	}
	for _, biases := range []map[string]float64{
		{"Cechi": math.NaN()},
		{"Cechi": math.Inf(-1)},
		{"Cechi": -5.1},
		{"Cechi": 5.1},
		{"Cechi": -0.5, " Cechi ": -0.8},
		{"\xff": -0.5},
	} {
		words := original
		words.Biases = biases
		if _, err := service.Save(words); err == nil {
			t.Fatalf("invalid entry biases accepted: %+v", biases)
		}
		got, err := service.Load()
		if err != nil || !reflect.DeepEqual(got, original) {
			t.Fatalf("invalid save replaced the existing files: %+v, %v", got, err)
		}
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
	if info, err := os.Stat(settingsPath); err != nil || !info.IsDir() {
		t.Fatalf("failed save replaced the directory: %v", err)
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

func TestHotWordsOmittedTokenizationUsesDynamic(t *testing.T) {
	service := &HotWordsService{store: portable.New(t.TempDir())}
	if err := service.store.WriteFile("hotwords.json", []byte(`{"boost":2,"entries":[]}`)); err != nil {
		t.Fatal(err)
	}
	words, err := service.Load()
	if err != nil || words.Boost != 2 || words.Tokenization != "dynamic" {
		t.Fatalf("omitted method did not select dynamic: %+v, %v", words, err)
	}
	// An omitted method and an explicit default are the same active configuration.
	service.begin("64", kroko.HotWords{Boost: 2})
	state, err := service.Save(words)
	if err != nil || state.Pending || state.Status.Tokenization != "dynamic" {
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
	if err != nil || !reflect.DeepEqual(loaded, words) {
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

func TestHotWordsInvalidJSONEntriesDoNotLoad(t *testing.T) {
	service := &HotWordsService{store: portable.New(t.TempDir())}
	for _, data := range []string{
		`{"boost":1.5}`,
		`{"entries":null}`,
		`{"entries":[{"text":"DIT","bias":-5.1}]}`,
		`{"entries":[{"text":"DIT"},{"text":" DIT ","bias":0}]}`,
		`{"entries":[{"text":"DIT\nForlì"}]}`,
		`{"entries":[]}{}`,
	} {
		if err := service.store.WriteFile("hotwords.json", []byte(data)); err != nil {
			t.Fatal(err)
		}
		if _, err := service.Load(); err == nil {
			t.Fatalf("invalid configuration accepted: %s", data)
		}
		got, err := service.store.ReadFile("hotwords.json")
		if err != nil || string(got) != data {
			t.Fatalf("invalid file was modified: %s, %v", got, err)
		}
	}
}
