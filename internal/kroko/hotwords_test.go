package kroko

import (
	"math"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"
)

func TestHotWordsValidation(t *testing.T) {
	if got := DefaultHotWords(); got.Text != "" || got.Boost != 1.5 || got.Validate() != nil {
		t.Fatalf("unexpected defaults: %+v", got)
	}
	for _, value := range []float64{0, -1, math.NaN(), math.Inf(1), math.MaxFloat64, math.SmallestNonzeroFloat64} {
		if err := (HotWords{Boost: value}).Validate(); err == nil {
			t.Errorf("accepted bias %v", value)
		}
	}
	for _, text := range []string{"bad\x00word", string([]byte{0xff})} {
		if err := (HotWords{Text: text, Boost: 1.5}).Validate(); err == nil {
			t.Errorf("accepted invalid list %q", text)
		}
	}
}

func TestHotWordsStatusIsAnIndependentSnapshot(t *testing.T) {
	process := &Process{hotWords: HotWordsStatus{
		Mode:    "loaded",
		Loaded:  1,
		Entries: []HotWordStatus{{Phrase: "DIT", Sequences: []string{"▁DIT"}}},
	}}
	status := process.HotWordsStatus()
	status.Entries[0].Phrase = "changed"
	status.Entries[0].Sequences[0] = "changed"
	again := process.HotWordsStatus()
	if again.Entries[0].Phrase != "DIT" || again.Entries[0].Sequences[0] != "▁DIT" {
		t.Fatalf("caller modified the running session's report: %+v", again)
	}
}

func TestHotWordsGlobalSegmentationAndUnicode(t *testing.T) {
	// Taking the longest prefix first would leave an unrepresentable trailing d.
	tokens := map[string]int{"▁abc": 1, "▁ab": 2, "cd": 3}
	paths := segmentHotWord("abcd", tokens, true)
	if len(paths) != 1 || paths[0].text != "▁ab cd" {
		t.Fatalf("did not find the globally valid segmentation: %+v", paths)
	}
	tokens = map[string]int{"▁Caffè": 1, "▁Caff": 2, "è": 3, "▁": 4, "Caffè": 5, "C": 6, "affè": 7}
	paths = segmentHotWord("Caffe\u0300", tokens, true)
	want := []string{"▁Caffè", "▁Caff è", "▁ Caffè"}
	var got []string
	for _, path := range paths {
		got = append(got, path.text)
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("NFC or ordered alternatives changed: %v", got)
	}
	// Equal-length, equal-rank paths are sorted lexically, not by map iteration.
	tokens = map[string]int{"▁a": 1, "bc": 4, "▁ab": 2, "c": 3}
	for range 10 {
		paths = segmentHotWord("abc", tokens, true)
		if len(paths) != 2 || paths[0].text != "▁a bc" || paths[1].text != "▁ab c" {
			t.Fatalf("unstable tie order: %+v", paths)
		}
	}
}

func TestCompileHotWordsPreservesCaseAndReportsRejectedEntries(t *testing.T) {
	tokens, err := parseKrokoTokens("<blk> 0\n▁ 1\nDIT 2\nD 3\nIT 4\n▁DIT 5\n")
	if err != nil {
		t.Fatal(err)
	}
	rows, generated, count := compileHotWords(HotWords{Text: "DIT\n\ndit", Boost: 2}, tokens)
	if count != 3 || len(rows) != 2 || rows[0].Score != 2 || rows[0].Sequences[0] != "▁DIT" || strings.Contains(generated, ":") {
		t.Fatalf("unexpected compiled phrases: %v, %q, %d", rows, generated, count)
	}
	if rows[1].Line != 3 || rows[1].Error == "" || strings.Contains(generated, "dit") {
		t.Fatalf("unexpected rejected line or output: %v, %q", rows[1], generated)
	}
}

func TestPrepareHotWordsAndDecoderConfirmation(t *testing.T) {
	base := t.TempDir()
	list := "Gabriele Carioli\nDIT\n"
	tokens := map[string]int{"▁Gabriele": 1, "▁Carioli": 2, "▁DIT": 3}
	status := HotWordsStatus{Mode: "off"}
	args, report, count, cleanup := prepareHotWords(base, HotWords{Text: list, Boost: 2.5}, tokens, true, &status)
	defer cleanup()
	if status.Error != "" || count != 2 || len(status.Entries) != 2 {
		t.Fatalf("hotwords were not prepared: %+v, %d", status, count)
	}
	for _, want := range []string{"--hotwords-score=2.5", "--decoding-method=modified_beam_search", "--modeling-unit=tokens"} {
		if !slices.Contains(args, want) {
			t.Fatalf("missing %s in %v", want, args)
		}
	}
	var generated string
	for _, arg := range args {
		if path, ok := strings.CutPrefix(arg, "--hotwords-file="); ok {
			generated = path
		}
	}
	data, err := os.ReadFile(generated)
	if err != nil || string(data) != "▁Gabriele ▁Carioli\n▁DIT\n" {
		t.Fatalf("decoder file must contain only token symbols: %q, %v", data, err)
	}
	if filepath.Dir(generated) != filepath.Dir(report) {
		t.Fatalf("report and tokens do not share the session directory: %q, %q", generated, report)
	}
	for _, test := range []struct{ report, mode string }{
		{`{"encoded":true,"loaded":2}`, "loaded"},
		{`{"encoded":true,"loaded":1}`, "error"},
		{`{"encoded":false,"loaded":2}`, "error"},
		{`incomplete`, "unconfirmed"},
	} {
		if err := os.WriteFile(report, []byte(test.report), 0600); err != nil {
			t.Fatal(err)
		}
		actual := status
		confirmHotWords(report, count, &actual)
		if actual.Mode != test.mode || actual.Mode == "loaded" && actual.Loaded != 2 {
			t.Fatalf("unexpected decoder confirmation: %+v", actual)
		}
	}
	cleanup()
	if _, err := os.Stat(filepath.Dir(generated)); !os.IsNotExist(err) {
		t.Fatalf("temporary decoder files remain: %v", err)
	}
}

func TestPrepareHotWordsEmptyListAndUnsupportedRuntime(t *testing.T) {
	for _, test := range []struct {
		name, text, mode string
		report           bool
	}{
		{"empty", "\n \n", "off", true},
		{"unrepresentable", "missing", "error", true},
		{"old runtime", "DIT", "error", false},
	} {
		t.Run(test.name, func(t *testing.T) {
			base := t.TempDir()
			status := HotWordsStatus{Mode: "off"}
			args, report, count, cleanup := prepareHotWords(base, HotWords{Text: test.text, Boost: 1.5}, map[string]int{"▁DIT": 1}, test.report, &status)
			defer cleanup()
			entries, err := os.ReadDir(base)
			if len(args) != 0 || report != "" || count != 0 || status.Mode != test.mode || len(entries) != 0 || err != nil {
				t.Fatalf("unexpected disabled configuration: %v %q %d %+v %v", args, report, count, status, err)
			}
		})
	}
}

func TestCompileHotWordsDoesNotInterpretLiteralTextAsBias(t *testing.T) {
	tokens := map[string]int{"▁A": 1, "▁": 2, ":": 3, ":4.0": 4, "4": 5, ".": 6, "0": 7}
	rows, generated, count := compileHotWords(HotWords{Text: "A :4.0\nA", Boost: 2.5}, tokens)
	if count != 1 || len(rows) != 2 || rows[0].Phrase != "A :4.0" || rows[0].Error == "" {
		t.Fatalf("literal text was interpreted as a bias: %+v, %q, %d", rows, generated, count)
	}
	if generated != "▁A\n" || rows[1].Score != 2.5 {
		t.Fatalf("invalid tokens changed another entry: %+v, %q", rows, generated)
	}
	tokens["▁:"] = 8
	_, generated, count = compileHotWords(HotWords{Text: "A :4.0", Boost: 2.5}, tokens)
	if count != 1 || generated != "▁A ▁: 4 . 0\n" {
		t.Fatalf("a safe punctuation token was rejected: %q, %d", generated, count)
	}
}
