package kroko

import (
	"context"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

func TestCommunityRuntime(t *testing.T) {
	base := os.Getenv("LSDIT_KROKO_SMOKE")
	if base == "" {
		t.Skip("set LSDIT_KROKO_SMOKE to the portable package directory")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Minute)
	defer cancel()
	model, err := ModelForID(defaultModel)
	if err != nil {
		t.Fatal(err)
	}
	if !model.Cached(base) {
		if err := DownloadModel(ctx, http.DefaultClient, model.URL(), model.Path(base), model, func(int64, int64) {}); err != nil {
			t.Fatal(err)
		}
	}
	process, err := StartProcess(ctx, base, model, DefaultConfig(), "")
	if err != nil {
		t.Fatal(err)
	}
	defer process.Close()
	for session := 1; session <= 2; session++ {
		err := exerciseRuntimeStream(ctx, process)
		if err != nil {
			t.Fatalf("session %d: %v", session, err)
		}
	}
	select {
	case <-process.done:
		t.Fatal("the model server exited between or after sessions")
	default:
	}
}

func TestCommunityHotWordsRuntime(t *testing.T) {
	base := os.Getenv("LSDIT_KROKO_SMOKE")
	if base == "" {
		t.Skip("set LSDIT_KROKO_SMOKE to the portable package directory")
	}
	base, err := filepath.Abs(base)
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 6*time.Minute)
	defer cancel()
	model, err := ModelForID(defaultModel)
	if err != nil {
		t.Fatal(err)
	}
	if !model.Cached(base) {
		if err := DownloadModel(ctx, http.DefaultClient, model.URL(), model.Path(base), model, nil); err != nil {
			t.Fatal(err)
		}
	}
	for _, method := range []string{"greedy", "dynamic"} {
		t.Run(method, func(t *testing.T) {
			words := HotWords{Text: "Giuseppe", Boost: 1.5, Tokenization: method}
			process, err := StartProcess(ctx, base, model, DefaultConfig(), "", words)
			if err != nil {
				t.Fatal(err)
			}
			// Close this decoder before the next method reuses the cached model.
			defer process.Close()
			status := process.HotWordsStatus()
			if status.Mode != "loaded" || status.Tokenization != method || status.VocabularySize == 0 || len(status.Entries) != 1 || status.Error != "" || status.VocabularyWarning != "" {
				t.Fatalf("runtime did not load the hotwords: %+v", status)
			}
			if status.Loaded == 0 || status.Loaded != len(status.Entries[0].Sequences) || status.Entries[0].Tokenization != method || status.Entries[0].Error != "" {
				t.Fatalf("unexpected decoder sequence count: %+v", status)
			}
			if method == "greedy" && status.Loaded != 1 {
				t.Fatalf("greedy must load exactly one complete sequence: %+v", status)
			}
			if err := exerciseRuntimeStream(ctx, process); err != nil {
				t.Fatalf("hotword decoder stream: %v", err)
			}
		})
	}

	if _, err := os.Stat(model.Path(base) + ".vocabulary.json"); err != nil {
		t.Fatalf("model vocabulary was not cached: %v", err)
	}
}

// exerciseRuntimeStream checks that a prepared decoder accepts audio and finalizes.
func exerciseRuntimeStream(ctx context.Context, process *Process) error {
	socket, err := process.connect(ctx)
	if err != nil {
		return err
	}
	defer socket.Close()
	_ = socket.SetReadDeadline(time.Now().Add(20 * time.Second))
	_ = socket.SetWriteDeadline(time.Now().Add(5 * time.Second))
	if err := socket.WriteMessage(websocket.BinaryMessage, make([]byte, 16000*4)); err != nil {
		return err
	}
	if err := socket.WriteMessage(websocket.TextMessage, []byte("Done")); err != nil {
		return err
	}
	for {
		_, result, err := socket.ReadMessage()
		if err != nil {
			return err
		}
		if string(result) == "Done!" {
			return nil
		}
	}
}
