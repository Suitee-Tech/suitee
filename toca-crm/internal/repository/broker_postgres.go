package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-crm/internal/domain/broker"
	"github.com/oginoino/toca/pkg/database"
)

type brokerPostgresRepository struct {
	db *database.PostgresDB
}

func NewBrokerPostgresRepository(db *database.PostgresDB) *brokerPostgresRepository {
	return &brokerPostgresRepository{db: db}
}

func (r *brokerPostgresRepository) Create(ctx context.Context, b *broker.Broker) error {
	metadata, _ := json.Marshal(b)
	query := `INSERT INTO crm.brokers (id, tenant_id, metadata) VALUES ($1, $2, $3) RETURNING created_at`
	return r.db.QueryRowContext(ctx, query, b.ID, b.TenantID, metadata).Scan(&b.CreatedAt)
}

func (r *brokerPostgresRepository) GetByID(ctx context.Context, id string) (*broker.Broker, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM crm.brokers WHERE id = $1", id).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("broker not found: %w", err)
	}
	var b broker.Broker
	json.Unmarshal(metadata, &b)
	return &b, nil
}

func (r *brokerPostgresRepository) Update(ctx context.Context, b *broker.Broker) error {
	b.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(b)
	_, err := r.db.ExecContext(ctx, "UPDATE crm.brokers SET metadata = $1 WHERE id = $2", metadata, b.ID)
	return err
}

func (r *brokerPostgresRepository) Delete(ctx context.Context, id, tenantID string) error {
	_, err := r.db.ExecContext(ctx, "DELETE FROM crm.brokers WHERE id = $1 AND tenant_id = $2", id, tenantID)
	return err
}

func (r *brokerPostgresRepository) List(ctx context.Context, tenantID string) ([]*broker.Broker, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *brokerPostgresRepository) GetPerformance(ctx context.Context, brokerID, tenantID string) (*broker.BrokerPerformance, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *brokerPostgresRepository) GetByIDs(ctx context.Context, tenantID string, ids []string) (map[string]*broker.Broker, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}
