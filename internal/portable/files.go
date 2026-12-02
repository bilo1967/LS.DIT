// Package portable keeps user data beside the executable and publishes complete
// configuration files without truncating the previous contents during a save.
package portable

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync"
)

// Store shares a portable root and serializes access to its configuration files.
// It must be shared by services that read and update the same installation.
type Store struct {
	base string
	mu   sync.RWMutex
}

// New uses an explicit root, which also makes filesystem behavior testable.
func New(base string) *Store { return &Store{base: base} }

// Open locates the running executable; it never falls back to a user profile.
func Open() (*Store, error) {
	executable, err := os.Executable()
	if err != nil {
		return nil, err
	}
	return New(filepath.Dir(executable)), nil
}

// BaseDir is the root containing configuration, model caches and runtime files.
func (s *Store) BaseDir() string { return s.base }

// ConfigPath accepts only application-owned filenames, including the private key.
func (s *Store) ConfigPath(name string) (string, error) {
	switch name {
	case "signaling.json", "preferences.json", "voice-commands.json", "kroko.json", "kroko-pro.key", "hotwords.json", "hotwords-list.txt":
		return filepath.Join(s.base, "config", name), nil
	default:
		return "", fmt.Errorf("unsupported config filename: %s", name)
	}
}

// ReadFile reads one known configuration file under the shared read lock.
func (s *Store) ReadFile(name string) ([]byte, error) {
	path, err := s.ConfigPath(name)
	if err != nil {
		return nil, err
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	return os.ReadFile(path)
}

// ReadJSON decodes a complete file and includes its name in syntax errors.
func (s *Store) ReadJSON(name string, value any) error {
	data, err := s.ReadFile(name)
	if err != nil {
		return err
	}
	if err := json.Unmarshal(data, value); err != nil {
		return fmt.Errorf("%s: %w", name, err)
	}
	return nil
}

// SaveJSON writes the same readable JSON format used by hand-edited settings.
func (s *Store) SaveJSON(name string, value any) error {
	data, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		return err
	}
	return s.WriteFile(name, append(data, '\n'))
}

// WriteFile replaces a file only after the new contents have been fully written.
// os.Rename supports replacement on Windows too; a failed replacement leaves the
// original in place instead of removing it or shuffling a shared .bak file.
func (s *Store) WriteFile(name string, data []byte) error {
	path, err := s.ConfigPath(name)
	if err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(dir, ".lsdit-*.tmp")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	defer tmp.Close()
	if err := tmp.Chmod(0600); err != nil {
		return err
	}
	if _, err := tmp.Write(data); err != nil {
		return err
	}
	if err := tmp.Sync(); err != nil {
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), path)
}

// EnsureJSON creates defaults exclusively. Existing files, including malformed
// JSON, are left intact even if two application instances start together.
func (s *Store) EnsureJSON(name string, value any) error {
	path, err := s.ConfigPath(name)
	if err != nil {
		return err
	}
	data, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return err
	}
	file, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if errors.Is(err, os.ErrExist) {
		info, statErr := os.Stat(path)
		if statErr != nil {
			return statErr
		}
		if !info.Mode().IsRegular() {
			return fmt.Errorf("%s is not a regular file", path)
		}
		return nil
	}
	if err != nil {
		return err
	}
	_, writeErr := file.Write(append(data, '\n'))
	closeErr := file.Close()
	if err := errors.Join(writeErr, closeErr); err != nil {
		_ = os.Remove(path)
		return err
	}
	return nil
}

// ExistingDirectory checks an optional output directory without creating it.
// The absence of logs/ or debug/ is the user's opt-out from writing those files.
func (s *Store) ExistingDirectory(name string) (string, bool, error) {
	if name != "logs" && name != "debug" {
		return "", false, fmt.Errorf("unsupported output directory: %s", name)
	}
	dir := filepath.Join(s.base, name)
	info, err := os.Stat(dir)
	if errors.Is(err, os.ErrNotExist) {
		return "", false, nil
	}
	if err != nil {
		return "", false, err
	}
	if !info.IsDir() {
		return "", false, fmt.Errorf("%s is not a directory", dir)
	}
	return dir, true, nil
}
