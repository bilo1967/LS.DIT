package desktop

import (
	"fmt"
	"io/fs"
	"sync"
	"time"

	"github.com/bilo1967/LS.DIT/internal/portable"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

// Run initializes portable settings and owns the application's native lifetime.
// Assets contain the frontend directory embedded by the executable entry point.
func Run(assets fs.FS, buildNumber string) error {
	store, err := portable.Open()
	if err != nil {
		return err
	}
	if err := ensurePortableConfig(store); err != nil {
		return fmt.Errorf("portable config: %w", err)
	}
	content, err := fs.Sub(assets, "frontend")
	if err != nil {
		return err
	}

	config := &ConfigService{store: store}
	diagnostics := &KrokoDiagnosticsService{store: store}
	hotwords := &HotWordsService{store: store}
	app := application.New(application.Options{
		Name: "LS.DIT",
		Services: []application.Service{
			application.NewService(config),
			application.NewService(&VoiceCommandsService{store: store}),
			application.NewService(hotwords),
			application.NewService(diagnostics),
			application.NewService(&LogService{store: store}),
			application.NewService(&FrontendDiagnosticsService{store: store}),
		},
		Assets: application.AssetOptions{
			Handler: application.AssetFileServerFS(content),
		},
	})
	closeKroko := registerKrokoStream(app, config, diagnostics, hotwords)
	defer closeKroko()
	projection := &ProjectionService{app: app, config: config, buildNumber: buildNumber}
	app.RegisterService(application.NewService(projection))
	app.RegisterService(application.NewService(&InterpreterPreviewService{app: app}))

	window := app.Window.NewWithOptions(application.WebviewWindowOptions{
		Name:      "main",
		Title:     fmt.Sprintf("LS.DIT 2.0.%s", buildNumber),
		Width:     1060,
		Height:    640,
		MinWidth:  880,
		MinHeight: 640,
		MaxHeight: 640,
	})
	window.Center()
	// Give PeerJS time to send its explicit disconnect before ending every window.
	var closing sync.Once
	window.OnWindowEvent(events.Common.WindowClosing, func(event *application.WindowEvent) {
		event.Cancel()
		closing.Do(func() {
			window.ExecJS("window.dispatchEvent(new Event('sadit:main-closing'))")
			go func() {
				time.Sleep(350 * time.Millisecond)
				projection.FlushGeometry()
				app.Quit()
			}()
		})
	})
	window.Show()
	return app.Run()
}
