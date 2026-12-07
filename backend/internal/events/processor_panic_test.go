package events

import (
	"context"
	"path/filepath"
	"testing"
	"time"

	"gorm.io/driver/sqlite"
	"gorm.io/gorm"

	"github.com/allcallall/backend/internal/models"
)

func TestProcessorRecoversFromHandlerPanic(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "outbox-panic.db")), &gorm.Config{})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	if err := db.AutoMigrate(&models.EventOutbox{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}

	store := NewStore(db)
	ctx := context.Background()
	if _, err := store.Enqueue(ctx, EnqueueInput{
		AggregateType:  "test",
		AggregateID:    1,
		Event:          "test.panic",
		Payload:        map[string]any{"k": "v"},
		IdempotencyKey: "panic-1",
	}); err != nil {
		t.Fatalf("enqueue: %v", err)
	}

	for _, concurrency := range []int{1, 2} {
		proc := NewProcessor(store).WithConfig(ProcessorConfig{
			BatchSize:   10,
			Concurrency: concurrency,
		})
		proc.WithRetry(2, time.Millisecond)
		proc.Register("test.panic", func(context.Context, models.EventOutbox) error {
			panic("boom")
		})
		res, err := proc.ProcessBatch(ctx)
		if err != nil {
			t.Fatalf("concurrency=%d ProcessBatch returned error: %v", concurrency, err)
		}
		if res.Retried+res.Dead == 0 {
			t.Fatalf("concurrency=%d expected panicked event to be retried or dead-lettered, got %+v", concurrency, res)
		}
		if got := proc.currentConcurrency.Load(); got != 0 {
			t.Fatalf("concurrency=%d currentConcurrency leaked: %d", concurrency, got)
		}
		time.Sleep(5 * time.Millisecond)
	}
}
