package desktop

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"time"

	"github.com/bilo1967/LS.DIT/internal/kroko"
	"github.com/wailsapp/wails/v3/pkg/application"
)

// Wails supplies the cancellation and transport contract used by the core bridge.
var _ kroko.Stream = (*application.StreamConn)(nil)

// LoadKroko returns the selected model and endpoint thresholds for Settings.
func (s *ConfigService) LoadKroko() (kroko.Config, error) {
	cfg := kroko.DefaultConfig()
	if err := s.store.ReadJSON("kroko.json", &cfg); err != nil && !errors.Is(err, os.ErrNotExist) {
		return cfg, err
	}
	return cfg, cfg.Validate()
}

// SaveKroko persists only supported models and valid endpoint thresholds.
func (s *ConfigService) SaveKroko(cfg kroko.Config) error {
	if err := cfg.Validate(); err != nil {
		return err
	}
	return s.store.SaveJSON("kroko.json", cfg)
}

// acquireRecognition serializes model downloads and native sessions while letting
// a stopped or superseded client leave the queue immediately.
func acquireRecognition(ctx context.Context, slot chan struct{}) error {
	select {
	case slot <- struct{}{}:
		if err := ctx.Err(); err != nil {
			<-slot
			return err
		}
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

// registerKrokoStream adapts Wails to the shared Community/Pro loader. Runtime
// processes last for one recognition session; only licensed models receive a key.
func registerKrokoStream(app *application.App, config *ConfigService, diagnostics *KrokoDiagnosticsService, hotwords *HotWordsService) {
	slot := make(chan struct{}, 1)
	client := &http.Client{Timeout: 20 * time.Minute}
	app.HandleStream("kroko-audio", func(conn *application.StreamConn) {
		defer conn.Close()
		if err := acquireRecognition(conn.Context(), slot); err != nil {
			return
		}
		defer func() { <-slot }()
		report := func(stage string, err error) {
			if conn.Context().Err() == nil {
				_ = conn.SendJSON(map[string]string{"type": "error", "message": fmt.Sprintf("%s: %v", stage, err)})
			}
		}
		settings, err := config.LoadKroko()
		if err != nil {
			report("Configurazione Kroko", err)
			return
		}
		model, err := kroko.ModelForID(settings.Model)
		if err != nil {
			report("Modello Kroko", err)
			return
		}
		var key string
		if model.Pro {
			key, err = config.readProKey()
			if err != nil {
				report("Kroko Pro", err)
				return
			}
		}
		base := config.store.BaseDir()
		words, err := hotwords.Load()
		if err != nil {
			hotwords.failed(model.ID, err)
			report("Configurazione hotwords", err)
			return
		}
		hotwords.begin(model.ID, words)
		defer hotwords.end()
		start := time.Now()
		progress := func(phase string, bytes int64) {
			_ = conn.SendJSON(map[string]any{"type": "download", "phase": phase, "model": model.Label, "bytes": bytes})
		}
		if !model.Cached(base) {
			progress("start", 0)
			err = kroko.DownloadModel(conn.Context(), client, model.URL(), model.Path(base), model,
				func(bytes, total int64) { progress("progress", bytes) })
			if err != nil {
				if conn.Context().Err() == nil {
					hotwords.failed(model.ID, err)
				}
				report("Download Kroko", err)
				return
			}
			progress("complete", 0)
		} else {
			progress("cached", 0)
		}
		progress("starting", 0)
		process, err := kroko.StartProcess(conn.Context(), base, model, settings, key, words)
		if err != nil {
			if conn.Context().Err() == nil {
				hotwords.failed(model.ID, err)
			}
			report("Avvio Kroko", err)
			return
		}
		defer process.Close()
		hotwords.ready(process.HotWordsStatus())
		progress("connected", 0)
		if err := kroko.RunAudio(conn, process, model, time.Since(start).Milliseconds(), kroko.Diagnostics{
			Record: diagnostics.record, FinalSegment: diagnostics.finalSegment,
		}); err != nil {
			// RunAudio has already notified the client before closing its stream.
			log.Printf("Kroko stream: %v", err)
		}
	})
}
