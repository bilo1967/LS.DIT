package desktop

import (
	"errors"
	"fmt"
	"os"
	"strings"
	"sync"

	"github.com/bilo1967/LS.DIT/internal/kroko"
	"github.com/bilo1967/LS.DIT/internal/portable"
)

// ICEServer describes a STUN or TURN endpoint. TURN credentials stay local.
type ICEServer struct {
	URLs       string `json:"urls"`
	Username   string `json:"username,omitempty"`
	Credential string `json:"credential,omitempty"`
}

// SignalingConfig is shared by the Interpreter and Room roles.
type SignalingConfig struct {
	Host       string      `json:"host"`
	Port       int         `json:"port"`
	Path       string      `json:"path"`
	Secure     bool        `json:"secure"`
	ICEServers []ICEServer `json:"iceServers"`
}

// Preferences keeps shared values and independent role-specific choices.
// JSON field names remain stable for existing portable installations.
type Preferences struct {
	Common struct {
		Role string `json:"role"`
	} `json:"common"`
	Interpreter struct {
		OutputDeviceID string `json:"outputDeviceId"`
		MicrophoneID   string `json:"microphoneId"`
		VoiceEditorTab string `json:"voiceEditorTab,omitempty"`
	} `json:"interpreter"`
	Room struct {
		InputDeviceID          string            `json:"inputDeviceId"`
		HideProjectionTitlebar bool              `json:"hideProjectionTitlebar"`
		ProjectionAlwaysOnTop  bool              `json:"projectionAlwaysOnTop"`
		SubtitleTransparency   int               `json:"subtitleTransparency"`
		Projection             *ProjectionBounds `json:"projection,omitempty"`
	} `json:"room"`
}

// ProjectionBounds stores native window coordinates, including negative positions
// on monitors to the left of or above the primary display.
type ProjectionBounds struct {
	X      int `json:"x"`
	Y      int `json:"y"`
	Width  int `json:"width"`
	Height int `json:"height"`
}

// valid rejects unusable sizes while preserving ordinary multi-monitor positions.
func (b ProjectionBounds) valid() bool {
	return b.Width >= 160 && b.Width <= 16384 && b.Height >= 60 && b.Height <= 16384 &&
		b.X >= -100000 && b.X <= 100000 && b.Y >= -100000 && b.Y <= 100000
}

// ConfigService coordinates UI settings and native projection updates.
// The preferences lock covers each complete read-modify-write operation.
type ConfigService struct {
	store         *portable.Store
	preferencesMu sync.Mutex
}

// ensurePortableConfig creates defaults without overwriting existing files.
func ensurePortableConfig(store *portable.Store) error {
	for _, item := range []struct {
		file  string
		value any
	}{
		{"signaling.json", defaultSignaling()},
		{"preferences.json", defaultPreferences()},
		{"voice-commands.json", defaultVoiceCommands()},
		{"kroko.json", kroko.DefaultConfig()},
	} {
		if err := store.EnsureJSON(item.file, item.value); err != nil {
			return fmt.Errorf("cannot initialize %s: %w", item.file, err)
		}
	}
	return nil
}

// defaultSignaling supplies the shared PeerJS endpoint and public STUN servers.
func defaultSignaling() SignalingConfig {
	return SignalingConfig{
		Host: "0.peerjs.com", Port: 443, Path: "/", Secure: true,
		ICEServers: []ICEServer{
			{URLs: "stun:stun.l.google.com:19302"},
			{URLs: "stun:stun1.l.google.com:19302"},
		},
	}
}

// defaultPreferences leaves native devices and projection placement to the OS.
func defaultPreferences() Preferences {
	p := Preferences{}
	p.Common.Role = "interpreter"
	return p
}

// validateSignaling normalizes input and checks the same rules on load and save.
func validateSignaling(cfg *SignalingConfig) error {
	cfg.Host = strings.TrimSpace(cfg.Host)
	cfg.Path = strings.TrimSpace(cfg.Path)
	if cfg.Host == "" || strings.ContainsAny(cfg.Host, "/ \\") {
		return errors.New("hostname PeerJS non valido")
	}
	if cfg.Port < 1 || cfg.Port > 65535 {
		return errors.New("porta PeerJS non valida")
	}
	if !strings.HasPrefix(cfg.Path, "/") {
		return errors.New("il path PeerJS deve iniziare con /")
	}
	if len(cfg.ICEServers) > 12 {
		return errors.New("troppi server ICE")
	}
	for i := range cfg.ICEServers {
		s := &cfg.ICEServers[i]
		s.URLs = strings.TrimSpace(s.URLs)
		if !(strings.HasPrefix(s.URLs, "stun:") || strings.HasPrefix(s.URLs, "stuns:") ||
			strings.HasPrefix(s.URLs, "turn:") || strings.HasPrefix(s.URLs, "turns:")) {
			return fmt.Errorf("URL ICE non valido nella riga %d", i+1)
		}
	}
	return nil
}

// LoadSignaling returns persisted network settings, using defaults for a missing file.
func (s *ConfigService) LoadSignaling() (SignalingConfig, error) {
	cfg := defaultSignaling()
	if err := s.store.ReadJSON("signaling.json", &cfg); err != nil && !errors.Is(err, os.ErrNotExist) {
		return cfg, err
	}
	err := validateSignaling(&cfg)
	return cfg, err
}

// SaveSignaling validates and persists shared signaling and ICE settings.
func (s *ConfigService) SaveSignaling(cfg SignalingConfig) error {
	if err := validateSignaling(&cfg); err != nil {
		return err
	}
	return s.store.SaveJSON("signaling.json", cfg)
}

// LoadPreferences restores audio choices and sanitizes unusable projection values.
func (s *ConfigService) LoadPreferences() (Preferences, error) {
	p := defaultPreferences()
	err := s.store.ReadJSON("preferences.json", &p)
	if errors.Is(err, os.ErrNotExist) {
		return p, nil
	}
	if p.Room.Projection != nil && !p.Room.Projection.valid() {
		p.Room.Projection = nil
	}
	if p.Room.SubtitleTransparency < 0 || p.Room.SubtitleTransparency > 100 {
		p.Room.SubtitleTransparency = 0
	}
	return p, err
}

// SavePreferences persists UI choices while preserving native projection state.
func (s *ConfigService) SavePreferences(p Preferences) error {
	s.preferencesMu.Lock()
	defer s.preferencesMu.Unlock()
	if p.Common.Role != "interpreter" && p.Common.Role != "room" {
		return errors.New("ruolo non valido")
	}
	if p.Room.Projection != nil && !p.Room.Projection.valid() {
		return errors.New("dimensioni proiezione non valide")
	}
	if p.Room.SubtitleTransparency < 0 || p.Room.SubtitleTransparency > 100 {
		return errors.New("trasparenza proiezione non valida")
	}
	current, err := s.LoadPreferences()
	if err != nil {
		return err
	}
	// The projection window owns these fields; the settings dialog may be stale.
	p.Room.Projection = current.Room.Projection
	p.Room.SubtitleTransparency = current.Room.SubtitleTransparency
	return s.store.SaveJSON("preferences.json", p)
}

// SaveProjectionBounds updates geometry without replacing unrelated preferences.
func (s *ConfigService) SaveProjectionBounds(bounds ProjectionBounds) error {
	if !bounds.valid() {
		return errors.New("dimensioni proiezione non valide")
	}
	s.preferencesMu.Lock()
	defer s.preferencesMu.Unlock()
	p, err := s.LoadPreferences()
	if err != nil {
		return err
	}
	p.Room.Projection = &bounds
	return s.store.SaveJSON("preferences.json", p)
}

// saveSubtitleTransparency changes only the projection's own saved value.
func (s *ConfigService) saveSubtitleTransparency(value int) error {
	if value < 0 || value > 100 {
		return fmt.Errorf("trasparenza non valida: %d", value)
	}
	s.preferencesMu.Lock()
	defer s.preferencesMu.Unlock()
	p, err := s.LoadPreferences()
	if err != nil {
		return err
	}
	p.Room.SubtitleTransparency = value
	return s.store.SaveJSON("preferences.json", p)
}
