package desktop

import (
	"errors"
	"os"
	"strings"
)

// validateProKey applies the same checks to edited and persisted license keys.
func validateProKey(key string) error {
	if len(key) != 64 {
		return errors.New("la chiave Kroko Pro deve contenere 64 caratteri")
	}
	for _, r := range key {
		if !(r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9') {
			return errors.New("chiave Kroko Pro non valida")
		}
	}
	return nil
}

// HasProKey reports availability without returning a secret to the frontend.
func (s *ConfigService) HasProKey() (bool, error) {
	raw, err := s.store.ReadFile("kroko-pro.key")
	if errors.Is(err, os.ErrNotExist) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return validateProKey(strings.TrimSpace(string(raw))) == nil, nil
}

// SaveProKey keeps a blank field unchanged and saves the key separately from JSON
// settings, which users may share for troubleshooting.
func (s *ConfigService) SaveProKey(key string) error {
	key = strings.TrimSpace(key)
	if key == "" {
		return nil
	}
	if err := validateProKey(key); err != nil {
		return err
	}
	return s.store.WriteFile("kroko-pro.key", []byte(key))
}

// readProKey validates a local key only when a Pro model is about to start.
func (s *ConfigService) readProKey() (string, error) {
	raw, err := s.store.ReadFile("kroko-pro.key")
	if errors.Is(err, os.ErrNotExist) {
		return "", errors.New("inserire la chiave Kroko Pro nelle Impostazioni")
	}
	if err != nil {
		return "", err
	}
	key := strings.TrimSpace(string(raw))
	if err := validateProKey(key); err != nil {
		return "", err
	}
	return key, nil
}
