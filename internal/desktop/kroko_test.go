package desktop

import (
	"context"
	"errors"
	"testing"
	"time"
)

func TestQueuedRecognitionCanBeCancelledWithoutTakingSlot(t *testing.T) {
	slot := make(chan struct{}, 1)
	if err := acquireRecognition(context.Background(), slot); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	result := make(chan error, 1)
	go func() { result <- acquireRecognition(ctx, slot) }()
	cancel()
	select {
	case err := <-result:
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("queued cancellation returned %v", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("cancelled session stayed queued behind active recognition")
	}
	if len(slot) != 1 {
		t.Fatal("cancelled waiter released another session's slot")
	}
	<-slot
	if err := acquireRecognition(ctx, slot); !errors.Is(err, context.Canceled) {
		t.Fatalf("already-cancelled context acquired a free slot: %v", err)
	}
	if len(slot) != 0 {
		t.Fatal("cancelled client retained the slot")
	}
	if err := acquireRecognition(context.Background(), slot); err != nil {
		t.Fatalf("slot unusable after cancellation: %v", err)
	}
	<-slot
}
