package services

import (
	"context"
	"errors"
	"math/big"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/timeutil"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
)

// runInServiceOrFallbackTx executes work inside a verified service-role Postgres
// transaction when available so domain mutations and financial.journal_entries
// share one ACID transaction. When already inside a transaction or running
// without a Postgres BYPASSRLS role (e.g., unit tests / single-role dev DB), it
// participates in the existing TX or falls back to RunInTx cleanly.
func runInServiceOrFallbackTx(ctx context.Context, db *database.PostgresDB, work func(context.Context) error) error {
	if database.TxFromCtx(ctx) != nil || db == nil {
		return work(ctx)
	}
	err := db.RunInServiceContext(ctx, work)
	if err == nil || !errors.Is(err, database.ErrServiceRoleRequired) {
		return err
	}
	return db.RunInTx(ctx, func(tx *sqlx.Tx) error {
		return work(database.WithTx(ctx, tx))
	})
}

// mulDivRemBig computes (a * b) / divisor and (a * b) % divisor without int64
// intermediate multiplication overflow.
func mulDivRemBig(a, b, divisor int64) (int64, int64) {
	if divisor == 0 {
		return 0, 0
	}
	prod := new(big.Int).Mul(big.NewInt(a), big.NewInt(b))
	div := big.NewInt(divisor)
	q, r := new(big.Int), new(big.Int)
	q.QuoRem(prod, div, r)
	return q.Int64(), r.Int64()
}

// chargeDaysOverdue computes overdue days using the tenant's configured
// timezone rather than a single global offset.
func chargeDaysOverdue(ctx context.Context, tenantID string, c *charge.Charge) int {
	if c == nil {
		return 0
	}
	return c.OverdueDays(time.Now(), timeutil.LocationForTenant(ctx, tenantID))
}
