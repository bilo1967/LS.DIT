package desktop

import (
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"os"
	"strings"
	"sync"
	"unicode/utf8"

	"github.com/bilo1967/LS.DIT/internal/kroko"
	"github.com/bilo1967/LS.DIT/internal/portable"
)

// HotWordsState separates the active decoder report from settings saved for later.
type HotWordsState struct {
	Active  bool                 `json:"active"`
	Pending bool                 `json:"pending"`
	Status  kroko.HotWordsStatus `json:"status"`
}

// HotWordsService owns the editable list and remembers the current session's copy.
// Saving never stops, starts or otherwise changes the recognizer.
type HotWordsService struct {
	store   *portable.Store
	mu      sync.Mutex
	active  bool
	current kroko.HotWords
	status  kroko.HotWordsStatus
}

// normalizeHotWordsText accepts ordinary UTF-8 lists edited on Windows or Unix.
func normalizeHotWordsText(text string) string {
	text = strings.TrimPrefix(text, "\ufeff")
	text = strings.ReplaceAll(text, "\r\n", "\n")
	return strings.TrimSpace(strings.ReplaceAll(text, "\r", "\n"))
}

// normalizeHotWords associates optional scores with canonical, case-sensitive
// phrases and removes scores for entries no longer present in the editable list.
func normalizeHotWords(words kroko.HotWords) (kroko.HotWords, error) {
	words.Text = normalizeHotWordsText(words.Text)
	words.Tokenization = words.EffectiveTokenization()
	biases := make(map[string]float64, len(words.Biases))
	for phrase, score := range words.Biases {
		if !utf8.ValidString(phrase) || strings.ContainsRune(phrase, '\x00') {
			return words, errors.New("Le espressioni con bias devono contenere testo UTF-8 valido.")
		}
		phrase = kroko.NormalizeHotWordPhrase(phrase)
		if previous, exists := biases[phrase]; exists && previous != score {
			return words, fmt.Errorf("L'espressione %q ha bias diversi.", phrase)
		}
		biases[phrase] = score
	}
	words.Biases = biases
	if err := words.Validate(); err != nil {
		return words, err
	}
	words.Biases = nil
	for _, line := range strings.Split(words.Text, "\n") {
		phrase := kroko.NormalizeHotWordPhrase(line)
		if score, exists := biases[phrase]; exists {
			if words.Biases == nil {
				words.Biases = make(map[string]float64)
			}
			words.Biases[phrase] = score
		}
	}
	return words, nil
}

// comparableHotWords ignores whitespace that the token compiler also ignores.
func comparableHotWords(words kroko.HotWords) kroko.HotWords {
	var lines []string
	for _, line := range strings.Split(normalizeHotWordsText(words.Text), "\n") {
		if text := kroko.NormalizeHotWordPhrase(line); text != "" {
			lines = append(lines, text)
		}
	}
	words.Text = strings.Join(lines, "\n")
	words.Tokenization = words.EffectiveTokenization()
	return words
}

// sameHotWords compares the optional maps without exposing mutable session data.
func sameHotWords(a, b kroko.HotWords) bool {
	a, b = comparableHotWords(a), comparableHotWords(b)
	return a.Text == b.Text && a.Boost == b.Boost && a.Tokenization == b.Tokenization && maps.Equal(a.Biases, b.Biases)
}

// hotWordsEntry stores a phrase and its optional override together.
// A pointer distinguishes an inherited bias from an explicit zero.
type hotWordsEntry struct {
	Text string   `json:"text"`
	Bias *float64 `json:"bias,omitempty"`
}

// hotWordsFile is the single on-disk configuration. The frontend and decoder
// retain their existing in-memory representation.
type hotWordsFile struct {
	Boost        float64         `json:"boost"`
	Tokenization string          `json:"tokenization"`
	Entries      []hotWordsEntry `json:"entries"`
}

// loadLocked reads the complete configuration as one snapshot under the lock.
func (s *HotWordsService) loadLocked() (kroko.HotWords, error) {
	words := kroko.DefaultHotWords()
	data, err := s.store.ReadFile("hotwords.json")
	if errors.Is(err, os.ErrNotExist) {
		return words, nil
	}
	if err != nil {
		return words, err
	}
	settings := hotWordsFile{Boost: words.Boost, Tokenization: words.Tokenization}
	raw := strings.TrimPrefix(string(data), "\ufeff")
	if !utf8.ValidString(raw) {
		return words, errors.New("hotwords.json deve contenere testo UTF-8 valido.")
	}
	decoder := json.NewDecoder(strings.NewReader(raw))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&settings); err != nil {
		return words, fmt.Errorf("hotwords.json: %w", err)
	}
	if !json.Valid([]byte(raw)) || settings.Entries == nil {
		return words, errors.New("hotwords.json deve contenere un array entries valido.")
	}
	words.Boost = settings.Boost
	words.Tokenization = settings.Tokenization
	lines := make([]string, 0, len(settings.Entries))
	seen := make(map[string]*float64)
	for _, entry := range settings.Entries {
		phrase := kroko.NormalizeHotWordPhrase(entry.Text)
		if phrase == "" || strings.ContainsAny(entry.Text, "\r\n\x00") {
			return words, errors.New("Ogni hotword deve contenere una sola espressione non vuota.")
		}
		if previous, exists := seen[phrase]; exists {
			if (previous == nil) != (entry.Bias == nil) || (previous != nil && entry.Bias != nil && *previous != *entry.Bias) {
				return words, fmt.Errorf("L'espressione %q ha bias diversi.", phrase)
			}
		}
		seen[phrase] = entry.Bias
		lines = append(lines, entry.Text)
		if entry.Bias != nil {
			if words.Biases == nil {
				words.Biases = make(map[string]float64)
			}
			words.Biases[phrase] = *entry.Bias
		}
	}
	words.Text = strings.Join(lines, "\n")
	return normalizeHotWords(words)
}

// Load supplies defaults when no hotword configuration has been saved yet.
func (s *HotWordsService) Load() (kroko.HotWords, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.loadLocked()
}

// Save atomically replaces the single JSON file without changing the recognizer.
func (s *HotWordsService) Save(words kroko.HotWords) (HotWordsState, error) {
	var err error
	words, err = normalizeHotWords(words)
	if err != nil {
		return HotWordsState{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	settings := hotWordsFile{
		Boost:        words.Boost,
		Tokenization: words.Tokenization,
		Entries:      make([]hotWordsEntry, 0),
	}
	for _, line := range strings.Split(words.Text, "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		entry := hotWordsEntry{Text: line}
		if bias, exists := words.Biases[kroko.NormalizeHotWordPhrase(line)]; exists {
			entry.Bias = &bias
		}
		settings.Entries = append(settings.Entries, entry)
	}
	if err := s.store.SaveJSON("hotwords.json", settings); err != nil {
		return HotWordsState{}, err
	}
	return s.stateLocked(words), nil
}

// stateLocked returns independent slices so callers cannot mutate the live report.
func (s *HotWordsService) stateLocked(saved kroko.HotWords) HotWordsState {
	status := s.status
	if status.Mode == "" {
		status.Mode = "inactive"
	}
	status.Entries = append([]kroko.HotWordStatus(nil), status.Entries...)
	for i := range status.Entries {
		status.Entries[i].Sequences = append([]string(nil), status.Entries[i].Sequences...)
	}
	return HotWordsState{
		Active:  s.active,
		Pending: s.active && !sameHotWords(saved, s.current),
		Status:  status,
	}
}

// Status compares files with the configuration used to start the current decoder.
func (s *HotWordsService) Status() (HotWordsState, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	saved, err := s.loadLocked()
	if err != nil {
		return HotWordsState{}, err
	}
	return s.stateLocked(saved), nil
}

// begin captures settings once, including while the model is being downloaded.
func (s *HotWordsService) begin(model string, words kroko.HotWords) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.active, s.current = true, words
	s.current.Biases = maps.Clone(words.Biases)
	s.status = kroko.HotWordsStatus{Model: model, Mode: "starting", Tokenization: words.EffectiveTokenization()}
}

// ready stores the decoder's actual loading report without touching saved values.
func (s *HotWordsService) ready(status kroko.HotWordsStatus) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.status = status
}

// failed records a startup error without leaving a stale successful confirmation.
func (s *HotWordsService) failed(model string, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.status = kroko.HotWordsStatus{Model: model, Mode: "error", Error: err.Error()}
}

// end keeps the last report for inspection and marks it as belonging to a stopped session.
func (s *HotWordsService) end() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.active = false
	if s.status.Mode == "starting" {
		s.status.Mode = "inactive"
	}
}
