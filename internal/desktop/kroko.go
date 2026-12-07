package desktop

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"time"

	"github.com/bilo1967/dit-asrlib/kroko"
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

// registerKrokoStream adapts Wails to the shared Community/Pro loader.
// One resident process is shared by successive, independent audio sessions.
func registerKrokoStream(app *application.App, config *ConfigService, diagnostics *KrokoDiagnosticsService, hotwords *HotWordsService) func() {
	resident := newResidentKroko()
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
		parameters, err := config.store.ReadFile("parameters.json")
		if err != nil && !errors.Is(err, os.ErrNotExist) {
			report("Parametri Kroko", err)
			return
		}
		// Include presence as well as contents: a present empty file is invalid.
		request := residentKrokoConfig{
			settings: settings, modelID: model.ID, key: key, words: words,
			parameters: string(parameters), parametersPresent: err == nil,
		}
		request.settings.Model = model.ID
		hotwords.begin(model.ID, words)
		defer hotwords.end()
		start := time.Now()
		progress := func(phase string, bytes int64) {
			_ = conn.SendJSON(map[string]any{"type": "download", "phase": phase, "model": model.Label, "bytes": bytes})
		}
		// Keep the download and runtime startup inside the same serialized lease.
		process, reused, err := resident.acquire(conn.Context(), request, func(ctx context.Context) (*kroko.Process, error) {
			if !model.Cached(base) {
				progress("start", 0)
				if err := kroko.DownloadModel(ctx, client, model.URL(), model.Path(base), model,
					func(bytes, total int64) { progress("progress", bytes) }); err != nil {
					return nil, fmt.Errorf("download Kroko: %w", err)
				}
				progress("complete", 0)
			} else {
				progress("cached", 0)
			}
			progress("starting", 0)
			return kroko.StartProcess(ctx, base, model, settings, key, words)
		})
		if err != nil {
			if conn.Context().Err() == nil {
				hotwords.failed(model.ID, err)
			}
			report("Avvio Kroko", err)
			return
		}
		if reused {
			progress("resident", 0)
		}
		hotwords.ready(process.HotWordsStatus())
		progress("connected", 0)
		if err := kroko.RunAudio(conn, process, model, time.Since(start).Milliseconds(), kroko.Diagnostics{
			Record: diagnostics.record, FinalSegment: diagnostics.finalSegment,
		}); err != nil {
			// RunAudio has already notified the client before closing its stream.
			log.Printf("Kroko stream: %v", err)
			// A broken process must not be reused on the next start.
			resident.discard()
		}
	})
	return func() {
		// Cancel immediately, then wait for the in-flight lease to release
		// its process before returning from application shutdown.
		resident.cancel()
		slot <- struct{}{}
		resident.discard()
		<-slot
	}
}
