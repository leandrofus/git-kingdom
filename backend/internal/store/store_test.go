package store

import (
	"context"
	"testing"
)

func TestOpenInMemoryAndMigrate(t *testing.T) {
	ctx := context.Background()
	st, err := Open(ctx, ":memory:")
	if err != nil {
		t.Fatalf("failed to open in-memory sqlite: %v", err)
	}
	defer st.Close()

	// Verify schema_migrations recorded 001_init.sql
	var count int
	if err := st.DB.QueryRowContext(ctx, `SELECT COUNT(*) FROM schema_migrations`).Scan(&count); err != nil {
		t.Fatalf("query schema_migrations: %v", err)
	}
	if count < 2 {
		t.Fatalf("expected at least 2 applied migrations, got %d", count)
	}
}
