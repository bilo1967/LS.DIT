package desktop

import (
	"testing"

	"github.com/bilo1967/dit-asrlib/kroko"
)

func TestResidentKrokoConfiguration(t *testing.T) {
	cfg := residentKrokoConfig{settings: kroko.DefaultConfig(), modelID: "64", words: kroko.DefaultHotWords()}
	cfg.words.Text = "Unione Ciechi"
	if !cfg.matches(cfg) {
		t.Fatal("identical configuration must reuse the process")
	}
	equivalent := cfg
	equivalent.words.Text = " Unione   Ciechi "
	if !cfg.matches(equivalent) {
		t.Fatal("equivalent hotword whitespace must reuse the process")
	}
	for name, change := range map[string]func(*residentKrokoConfig){
		"model":      func(c *residentKrokoConfig) { c.modelID = "128" },
		"endpoint":   func(c *residentKrokoConfig) { c.settings.Rule1MinTrailingSilence = 2 },
		"license":    func(c *residentKrokoConfig) { c.key = "different" },
		"parameters": func(c *residentKrokoConfig) { c.parameters = "{}" },
		"empty file": func(c *residentKrokoConfig) { c.parametersPresent = true },
		"phrase":     func(c *residentKrokoConfig) { c.words.Text = "DIT" },
		"boost":      func(c *residentKrokoConfig) { c.words.Boost = 2 },
		"tokenizer":  func(c *residentKrokoConfig) { c.words.Tokenization = "greedy" },
		"bias":       func(c *residentKrokoConfig) { c.words.Biases = map[string]float64{"Unione Ciechi": -1} },
	} {
		t.Run(name, func(t *testing.T) {
			next := cfg
			change(&next)
			if cfg.matches(next) {
				t.Fatal("changed decoder settings must reload the process")
			}
		})
	}
}
