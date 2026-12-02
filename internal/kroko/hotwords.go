package kroko

import (
	"encoding/json"
	"errors"
	"math"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"

	"golang.org/x/text/unicode/norm"
)

// HotWords contains the editable phrase list and its global decoder bias.
type HotWords struct {
	Text  string  `json:"text"`
	Boost float64 `json:"boost"`
}

// DefaultHotWords starts with an empty list and the same bias as DIT.tafono.
func DefaultHotWords() HotWords {
	return HotWords{Boost: 1.5}
}

// Validate keeps the list UTF-8 and the bias representable by Kroko.
func (words HotWords) Validate() error {
	if !(float32(words.Boost) > 0) || words.Boost > math.MaxFloat32 {
		return errors.New("Il bias delle hotword deve essere un numero positivo finito.")
	}
	if !utf8.ValidString(words.Text) || strings.ContainsRune(words.Text, '\x00') {
		return errors.New("La lista delle hotword deve contenere testo UTF-8 valido.")
	}
	return nil
}

// HotWordStatus reports the generated alternatives for one user-entered phrase.
type HotWordStatus struct {
	Line      int      `json:"line"`
	Phrase    string   `json:"phrase"`
	Score     float64  `json:"score"`
	Sequences []string `json:"sequences,omitempty"`
	Error     string   `json:"error,omitempty"`
}

// HotWordsStatus describes the vocabulary and the decoder confirmation for a session.
type HotWordsStatus struct {
	Model             string          `json:"model"`
	VocabularySize    int             `json:"vocabularySize"`
	VocabularyWarning string          `json:"vocabularyWarning,omitempty"`
	Mode              string          `json:"mode"`
	Entries           []HotWordStatus `json:"entries,omitempty"`
	Loaded            int             `json:"loaded"`
	Error             string          `json:"error,omitempty"`
}

// HotWordsStatus returns the session report without exposing its mutable slices.
func (p *Process) HotWordsStatus() HotWordsStatus {
	status := p.hotWords
	status.Entries = slices.Clone(status.Entries)
	for i := range status.Entries {
		status.Entries[i].Sequences = slices.Clone(status.Entries[i].Sequences)
	}
	return status
}

// hotWordAlternatives retains the same three best segmentations as DIT.tafono.
const hotWordAlternatives = 3

type tokenPath struct {
	length int
	rank   uint64
	text   string
}

// Package tables contain IDs, not the tokenizer's original merge rules.
// Keep a few viable paths, favoring fewer pieces and using IDs to break ties.
func segmentHotWord(phrase string, tokens map[string]int, wordBoundary bool) []tokenPath {
	separator := ""
	if wordBoundary {
		separator = "▁"
	}
	words := strings.Fields(norm.NFC.String(phrase))
	text := strings.Join(words, separator)
	if wordBoundary {
		text = separator + text
	}
	paths := make([][]tokenPath, len(text)+1)
	paths[len(text)] = []tokenPath{{}}
	for offset := len(text) - 1; offset >= 0; offset-- {
		if text[offset]&0xc0 == 0x80 {
			continue
		}
		for symbol, id := range tokens {
			// Kroko reserves a token starting with ':' for a per-entry score.
			if symbol == "" || strings.HasPrefix(symbol, "<") || strings.HasPrefix(symbol, ":") || !strings.HasPrefix(text[offset:], symbol) {
				continue
			}
			for _, suffix := range paths[offset+len(symbol)] {
				sequence := symbol
				if suffix.text != "" {
					sequence += " " + suffix.text
				}
				paths[offset] = append(paths[offset], tokenPath{suffix.length + 1, suffix.rank + uint64(id), sequence})
			}
		}
		slices.SortFunc(paths[offset], func(a, b tokenPath) int {
			if a.length != b.length {
				return a.length - b.length
			}
			if a.rank != b.rank {
				if a.rank < b.rank {
					return -1
				}
				return 1
			}
			return strings.Compare(a.text, b.text)
		})
		paths[offset] = paths[offset][:min(len(paths[offset]), hotWordAlternatives)]
	}
	return paths[0]
}

// compileHotWords keeps phrase case and never treats user text as decoder options.
func compileHotWords(words HotWords, tokens map[string]int) ([]HotWordStatus, string, int) {
	var rows []HotWordStatus
	var file strings.Builder
	var count int
	wordBoundary := false
	for symbol := range tokens {
		if strings.HasPrefix(symbol, "▁") {
			wordBoundary = true
			break
		}
	}
	for index, line := range strings.Split(words.Text, "\n") {
		parts := strings.Fields(line)
		if len(parts) == 0 {
			continue
		}
		row := HotWordStatus{Line: index + 1, Score: words.Boost}
		row.Phrase = strings.Join(parts, " ")
		for _, option := range segmentHotWord(row.Phrase, tokens, wordBoundary) {
			row.Sequences = append(row.Sequences, option.text)
			file.WriteString(option.text + "\n")
			count++
		}
		if len(row.Sequences) == 0 {
			row.Error = "Il modello attivo non può rappresentare questa grafia."
		}
		rows = append(rows, row)
	}
	return rows, file.String(), count
}

// confirmHotWords distinguishes a generated file from sequences accepted by the decoder.
func confirmHotWords(path string, expected int, status *HotWordsStatus) {
	var report struct {
		Encoded bool `json:"encoded"`
		Loaded  int  `json:"loaded"`
	}
	raw, err := os.ReadFile(path)
	if err != nil || json.Unmarshal(raw, &report) != nil {
		status.Mode = "unconfirmed"
		status.Error = "Kroko non ha confermato il caricamento delle hotword generate."
		return
	}
	if !report.Encoded || report.Loaded != expected {
		status.Mode = "error"
		status.Error = "Kroko non ha caricato tutte le sequenze di hotword generate."
		return
	}
	status.Mode = "loaded"
	status.Loaded = report.Loaded
}

// prepareHotWords creates session-owned decoder files; the editable list stays untouched.
func prepareHotWords(tempDir string, words HotWords, tokens map[string]int, canReport bool, status *HotWordsStatus) ([]string, string, int, func()) {
	cleanup := func() {}
	if err := words.Validate(); err != nil {
		status.Mode, status.Error = "error", err.Error()
		return nil, "", 0, cleanup
	}
	if strings.TrimSpace(words.Text) == "" {
		return nil, "", 0, cleanup
	}
	if len(tokens) == 0 {
		status.Mode, status.Error = "error", "Il vocabolario del modello attivo non è disponibile."
		return nil, "", 0, cleanup
	}
	entries, data, count := compileHotWords(words, tokens)
	status.Entries = entries
	if count == 0 {
		status.Mode, status.Error = "error", "Nessuna hotword può essere rappresentata dal modello attivo."
		return nil, "", 0, cleanup
	}
	if !canReport {
		status.Mode, status.Error = "error", "Il runtime Kroko installato non supporta le hotword in token. Aggiorna il runtime."
		return nil, "", 0, cleanup
	}
	generatedDir, err := os.MkdirTemp(tempDir, ".kroko-hotwords-*")
	if err != nil {
		status.Mode, status.Error = "error", err.Error()
		return nil, "", 0, cleanup
	}
	cleanup = func() { _ = os.RemoveAll(generatedDir) }
	wordsPath := filepath.Join(generatedDir, "hotwords.txt")
	if err := os.WriteFile(wordsPath, []byte(data), 0600); err != nil {
		cleanup()
		status.Mode, status.Error = "error", err.Error()
		return nil, "", 0, func() {}
	}
	reportPath := filepath.Join(generatedDir, "report.json")
	args := []string{
		"--decoding-method=modified_beam_search",
		"--modeling-unit=tokens",
		"--hotwords-file=" + wordsPath,
		"--hotwords-score=" + strconv.FormatFloat(words.Boost, 'g', -1, 32),
		"--hotwords-report-file=" + reportPath,
	}
	return args, reportPath, count, cleanup
}
