package portable

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

func TestConfigFilesStayUnderPortableRoot(t *testing.T) {
	root := t.TempDir()
	store := New(root)
	for _, name := range []string{"signaling.json", "preferences.json", "voice-commands.json", "kroko.json", "kroko-pro.key", "hotwords.json", "hotwords-list.txt"} {
		got, err := store.ConfigPath(name)
		want := filepath.Join(root, "config", name)
		if err != nil || got != want {
			t.Fatalf("%s: got %q, %v; want %q", name, got, err, want)
		}
	}
	for _, invalid := range []string{"../preferences.json", "other.json", "config/signaling.json", `..\preferences.json`} {
		if _, err := store.ConfigPath(invalid); err == nil {
			t.Fatalf("invalid filename accepted: %s", invalid)
		}
	}
	if err := os.WriteFile(filepath.Join(root, "signaling.json"), []byte(`{"host":"wrong-location"}`), 0600); err != nil {
		t.Fatal(err)
	}
	var result map[string]any
	if err := store.ReadJSON("signaling.json", &result); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("read unexpectedly fell back outside config/: %v", err)
	}
}

func TestEnsureJSONPreservesMalformedExistingFile(t *testing.T) {
	store := New(t.TempDir())
	path, err := store.ConfigPath("preferences.json")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		t.Fatal(err)
	}
	original := []byte(`{"unfinished":`)
	if err := os.WriteFile(path, original, 0600); err != nil {
		t.Fatal(err)
	}
	if err := store.EnsureJSON("preferences.json", map[string]bool{"default": true}); err != nil {
		t.Fatal(err)
	}
	got, err := os.ReadFile(path)
	if err != nil || !bytes.Equal(got, original) {
		t.Fatalf("startup replaced the existing file: %q, %v", got, err)
	}
}

func TestSaveJSONReplacesExistingTargetAndCleansTemporaryFile(t *testing.T) {
	store := New(t.TempDir())
	if err := store.EnsureJSON("preferences.json", map[string]string{"role": "interpreter"}); err != nil {
		t.Fatal(err)
	}
	want := map[string]string{"role": "room", "device": "USB audio"}
	if err := store.SaveJSON("preferences.json", want); err != nil {
		t.Fatalf("cannot replace an existing configuration: %v", err)
	}
	var got map[string]string
	if err := store.ReadJSON("preferences.json", &got); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %#v; want %#v", got, want)
	}
	entries, err := os.ReadDir(filepath.Join(store.BaseDir(), "config"))
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 || entries[0].Name() != "preferences.json" {
		t.Fatalf("save left temporary or backup files: %v", entries)
	}
}

func TestOptionalDirectoriesRequireExplicitCreation(t *testing.T) {
	store := New(t.TempDir())
	for _, name := range []string{"logs", "debug"} {
		t.Run(name, func(t *testing.T) {
			if _, exists, err := store.ExistingDirectory(name); err != nil || exists {
				t.Fatalf("missing directory was enabled: %v, %v", exists, err)
			}
			path := filepath.Join(store.BaseDir(), name)
			if _, err := os.Stat(path); !errors.Is(err, os.ErrNotExist) {
				t.Fatalf("directory was created: %v", err)
			}
			if err := os.WriteFile(path, []byte("not a directory"), 0600); err != nil {
				t.Fatal(err)
			}
			if _, _, err := store.ExistingDirectory(name); err == nil {
				t.Fatal("accepted a file as an output directory")
			}
			if err := os.Remove(path); err != nil {
				t.Fatal(err)
			}
			if err := os.Mkdir(path, 0700); err != nil {
				t.Fatal(err)
			}
			got, exists, err := store.ExistingDirectory(name)
			if err != nil || !exists || got != path {
				t.Fatalf("explicit directory not enabled: %q, %v, %v", got, exists, err)
			}
		})
	}
}
