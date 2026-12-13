package postgres

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-ops/internal/models/opserrors"
)

// lockAndUpdateMetadata serializes row updates via SELECT ... FOR UPDATE inside
// a transaction and rejects stale overwrites with opserrors.ErrConcurrentModification.
func lockAndUpdateMetadata(
	ctx context.Context,
	db *database.PostgresDB,
	table, id, tenantID string,
	updatedAt *time.Time,
	marshalFn func() ([]byte, error),
	afterUpdate func(*sqlx.Tx) error,
) error {
	expected := *updatedAt
	err := db.RunInTx(ctx, func(tx *sqlx.Tx) error {
		var existingMeta []byte
		qLock := fmt.Sprintf(`SELECT metadata FROM %s WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL FOR UPDATE`, table)
		if err := tx.QueryRowContext(ctx, qLock, id, tenantID).Scan(&existingMeta); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return fmt.Errorf("%s not found: %w", table, err)
			}
			return err
		}
		var stamped struct {
			UpdatedAt time.Time `json:"updated_at"`
		}
		if err := json.Unmarshal(existingMeta, &stamped); err != nil {
			return err
		}
		if !expected.IsZero() && !stamped.UpdatedAt.IsZero() && !expected.Equal(stamped.UpdatedAt) {
			return opserrors.ErrConcurrentModification
		}

		*updatedAt = time.Now()
		metadata, err := marshalFn()
		if err != nil {
			return err
		}
		qUpdate := fmt.Sprintf(`UPDATE %s SET metadata = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3 AND deleted_at IS NULL`, table)
		res, err := tx.ExecContext(ctx, qUpdate, string(metadata), id, tenantID)
		if err != nil {
			return err
		}
		if rows, rowsErr := res.RowsAffected(); rowsErr == nil && rows == 0 {
			return opserrors.ErrConcurrentModification
		}
		if afterUpdate != nil {
			return afterUpdate(tx)
		}
		return nil
	})
	if err != nil {
		*updatedAt = expected
	}
	return err
}
