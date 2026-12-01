package kroko

import (
	"context"
	"net/http"
	"os"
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
		err := func() error {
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
		}()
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
