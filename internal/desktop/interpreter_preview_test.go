package desktop

import (
	"fmt"
	"sync"
	"testing"
)

func TestInterpreterPreviewKeepsLatestTextBeforeWindowCreation(t *testing.T) {
	service := &InterpreterPreviewService{}
	want := InterpreterPreviewState{Text: " prima riga\nSeconda riga <testo> ", Revision: 7}
	service.Update(want)
	if got := service.Snapshot(); got != want {
		t.Fatalf("initial window snapshot lost text or spacing: %+v", got)
	}
	service.Update(InterpreterPreviewState{Text: "stale", Revision: 6})
	service.Update(InterpreterPreviewState{Text: "duplicate", Revision: 7})
	if got := service.Snapshot(); got != want {
		t.Fatalf("older or duplicate snapshot replaced the current text: %+v", got)
	}
}

func TestInterpreterPreviewClearCannotBeUndoneByDelayedText(t *testing.T) {
	service := &InterpreterPreviewService{}
	service.Update(InterpreterPreviewState{Text: "prima", Revision: 0})
	if got := service.Snapshot(); got.Text != "prima" {
		t.Fatalf("first revision zero was not accepted: %+v", got)
	}
	service.Update(InterpreterPreviewState{Text: "testo confermato", Revision: 20})
	service.Update(InterpreterPreviewState{Revision: 21})
	service.Update(InterpreterPreviewState{Text: "testo in ritardo", Revision: 20})
	if got := service.Snapshot(); got.Text != "" || got.Revision != 21 {
		t.Fatalf("delayed text undid an explicit clear: %+v", got)
	}
	service.Update(InterpreterPreviewState{Text: "sessione successiva", Revision: 22})
	if got := service.Snapshot(); got.Text != "sessione successiva" || got.Revision != 22 {
		t.Fatalf("a new session did not continue after clear: %+v", got)
	}
}

func TestInterpreterPreviewConcurrentUpdatesKeepHighestRevision(t *testing.T) {
	service := &InterpreterPreviewService{}
	var workers sync.WaitGroup
	for revision := uint64(1); revision <= 128; revision++ {
		workers.Add(1)
		go func(revision uint64) {
			defer workers.Done()
			service.Update(InterpreterPreviewState{Text: fmt.Sprint(revision), Revision: revision})
			_ = service.Snapshot()
		}(revision)
	}
	workers.Wait()
	if got := service.Snapshot(); got.Revision != 128 || got.Text != "128" {
		t.Fatalf("concurrent updates lost the latest revision: %+v", got)
	}
}
