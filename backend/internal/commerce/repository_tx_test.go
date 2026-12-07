package commerce

import (
	"context"
	"errors"
	"testing"

	"gorm.io/driver/sqlite"
	"gorm.io/gorm"

	"github.com/allcallall/backend/internal/models"
)

// TestWithTxBindsStatementsToTheTransaction guards a bug that silently dropped
// paid purchases: HandleRevenueCatWebhook wrapped its work in
// RunInTransaction but every call inside the closure went through s.repo,
// which takes its own connection from the pool. The transaction therefore
// contained no statements, so a failure after the event row was inserted
// rolled back nothing, and the leftover row made every retry answer
// "already processed" - the purchase was never applied.
func TestWithTxBindsStatementsToTheTransaction(t *testing.T) {
	base := NewRepository(&gorm.DB{})
	tx := &gorm.DB{}

	bound := base.WithTx(tx)

	if bound.db != tx {
		t.Fatal("WithTx must make statements run on the transaction")
	}
	if bound == base {
		t.Fatal("WithTx must return a copy, not the same repository")
	}
	if base.db == tx {
		t.Fatal("WithTx must not mutate the original repository")
	}
}

func TestWithTxRollsBackDeleteOnMidTransactionError(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(t.TempDir()+"/tx.db"), &gorm.Config{})
	if err != nil {
		t.Fatalf("open sqlite failed: %v", err)
	}
	if err := db.AutoMigrate(&models.User{}, &models.Contact{}); err != nil {
		t.Fatalf("auto migrate failed: %v", err)
	}

	user := models.User{Email: "tx@example.com", PasswordHash: "hash", DisplayName: "TX", Status: "active"}
	if err := db.Create(&user).Error; err != nil {
		t.Fatalf("create user failed: %v", err)
	}
	contact := models.Contact{OwnerID: user.ID, ContactID: user.ID + 1}
	if err := db.Create(&contact).Error; err != nil {
		t.Fatalf("create contact failed: %v", err)
	}

	repo := NewRepository(db)
	injectedErr := errors.New("injected mid-tx failure")
	err = repo.RunInTransaction(context.Background(), func(tx *gorm.DB) error {
		txRepo := repo.WithTx(tx)
		if _, delErr := txRepo.DeleteContactsByUser(context.Background(), user.ID); delErr != nil {
			return delErr
		}
		return injectedErr
	})
	if !errors.Is(err, injectedErr) {
		t.Fatalf("expected injected error, got %v", err)
	}

	var count int64
	if err := db.Model(&models.Contact{}).Where("owner_id = ?", user.ID).Count(&count).Error; err != nil {
		t.Fatalf("count contacts failed: %v", err)
	}
	if count != 1 {
		t.Fatalf("expected contact deletion to roll back on error, remaining count=%d", count)
	}
}
