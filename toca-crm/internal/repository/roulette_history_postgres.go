package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
	"github.com/oginoino/toca/pkg/database"
)

type rouletteHistoryPostgresRepository struct {
	db *database.PostgresDB
}

func NewRouletteHistoryPostgresRepository(db *database.PostgresDB) *rouletteHistoryPostgresRepository {
	return &rouletteHistoryPostgresRepository{db: db}
}

func (r *rouletteHistoryPostgresRepository) Create(ctx context.Context, h *lead.RouletteHistory) error {
	if h.CreatedAt.IsZero() {
		h.CreatedAt = time.Now()
	}
	metadata, _ := json.Marshal(h)
	query := `INSERT INTO crm.roulette_history (id, tenant_id, metadata) VALUES ($1, $2, $3)`
	_, err := r.db.ExecContext(ctx, query, h.ID, h.TenantID, metadata)
	return err
}

func (r *rouletteHistoryPostgresRepository) List(ctx context.Context, tenantID string, limit, offset int64) ([]*lead.RouletteHistory, int64, error) {
	return nil, 0, fmt.Errorf("not implemented in postgres pilot")
}
