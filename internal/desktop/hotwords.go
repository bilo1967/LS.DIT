package desktop

import (
	"encoding/json"
	"errors"
	"os"
	"strings"
	"sync"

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

// comparableHotWords ignores whitespace that the token compiler also ignores.
func comparableHotWords(words kroko.HotWords) kroko.HotWords {
	var lines []string
	for _, line := range strings.Split(normalizeHotWordsText(words.Text), "\n") {
		if text := strings.Join(strings.Fields(line), " "); text != "" {
			lines = append(lines, text)
		}
	}
	words.Text = strings.Join(lines, "\n")
	words.Tokenization = words.EffectiveTokenization()
	return words
}

// loadLocked reads the list, bias and tokenization as one snapshot under the lock.
func (s *HotWordsService) loadLocked() (kroko.HotWords, error) {
	words := kroko.DefaultHotWords()
	settings := struct {
		Boost        float64 `json:"boost"`
		Tokenization string  `json:"tokenization"`
	}{Boost: words.Boost, Tokenization: words.Tokenization}
	data, err := s.store.ReadFile("hotwords.json")
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return words, err
	}
	if err == nil {
		if err := json.Unmarshal([]byte(strings.TrimPrefix(string(data), "\ufeff")), &settings); err != nil {
			return words, err
		}
	}
	words.Boost = settings.Boost
	words.Tokenization = settings.Tokenization
	words.Tokenization = words.EffectiveTokenization()
	list, err := s.store.ReadFile("hotwords-list.txt")
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return words, err
	}
	words.Text = normalizeHotWordsText(string(list))
	return words, words.Validate()
}

// Load supplies defaults when no hotword configuration has been saved yet.
func (s *HotWordsService) Load() (kroko.HotWords, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.loadLocked()
}

// Save writes the two portable files, restoring the old list if settings saving fails.
func (s *HotWordsService) Save(words kroko.HotWords) (HotWordsState, error) {
	words.Text = normalizeHotWordsText(words.Text)
	words.Tokenization = words.EffectiveTokenization()
	if err := words.Validate(); err != nil {
		return HotWordsState{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	previous, readErr := s.store.ReadFile("hotwords-list.txt")
	if readErr != nil && !errors.Is(readErr, os.ErrNotExist) {
		return HotWordsState{}, readErr
	}
	list := words.Text
	if list != "" {
		list += "\n"
	}
	if err := s.store.WriteFile("hotwords-list.txt", []byte(list)); err != nil {
		return HotWordsState{}, err
	}
	settings := struct {
		Boost        float64 `json:"boost"`
		Tokenization string  `json:"tokenization"`
	}{Boost: words.Boost, Tokenization: words.Tokenization}
	if err := s.store.SaveJSON("hotwords.json", settings); err != nil {
		var restoreErr error
		if readErr == nil {
			restoreErr = s.store.WriteFile("hotwords-list.txt", previous)
		} else {
			path, pathErr := s.store.ConfigPath("hotwords-list.txt")
			if pathErr != nil {
				restoreErr = pathErr
			} else {
				restoreErr = os.Remove(path)
			}
		}
		return HotWordsState{}, errors.Join(err, restoreErr)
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
		Pending: s.active && comparableHotWords(saved) != comparableHotWords(s.current),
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
