package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-ops/internal/domain/inspection"
	"github.com/oginoino/toca/toca-ops/internal/domain/key"
	"github.com/oginoino/toca/toca-ops/internal/domain/maintenance"
	"github.com/oginoino/toca/toca-ops/internal/domain/ticket"
)

type maintenancePostgresRepository struct {
	db *database.PostgresDB
}

func NewMaintenancePostgresRepository(db *database.PostgresDB) maintenance.Repository {
	return &maintenancePostgresRepository{db: db}
}

func (r *maintenancePostgresRepository) Create(ctx context.Context, m *maintenance.MaintenanceTicket) error {
	if m.ID == "" {
		m.ID = uuid.NewString()
	}
	m.CreatedAt = time.Now()
	metadata, _ := json.Marshal(m)
	query := `INSERT INTO ops.maintenance (id, tenant_id, metadata) VALUES ($1, $2, $3) RETURNING created_at`
	return r.db.QueryRowContext(ctx, query, m.ID, m.TenantID, metadata).Scan(&m.CreatedAt)
}

func (r *maintenancePostgresRepository) GetByID(ctx context.Context, id string) (*maintenance.MaintenanceTicket, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM ops.maintenance WHERE id = $1", id).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("maintenance not found: %w", err)
	}
	var m maintenance.MaintenanceTicket
	json.Unmarshal(metadata, &m)
	return &m, nil
}

func (r *maintenancePostgresRepository) Update(ctx context.Context, m *maintenance.MaintenanceTicket) error {
	m.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(m)
	_, err := r.db.ExecContext(ctx, "UPDATE ops.maintenance SET metadata = $1 WHERE id = $2 AND tenant_id = $3", metadata, m.ID, m.TenantID)
	return err
}

func (r *maintenancePostgresRepository) Delete(ctx context.Context, id string) error {
	_, err := r.db.ExecContext(ctx, "DELETE FROM ops.maintenance WHERE id = $1", id)
	return err
}

func (r *maintenancePostgresRepository) List(ctx context.Context, tenantID, status string, limit, offset int64) ([]*maintenance.MaintenanceTicket, int64, error) {
	return nil, 0, fmt.Errorf("not implemented in postgres pilot")
}

func (r *maintenancePostgresRepository) ListByProperty(ctx context.Context, tenantID, propertyID string, limit, offset int64) ([]*maintenance.MaintenanceTicket, int64, error) {
	return nil, 0, fmt.Errorf("not implemented in postgres pilot")
}

type keyPostgresRepository struct {
	db *database.PostgresDB
}

func NewKeyPostgresRepository(db *database.PostgresDB) key.Repository {
	return &keyPostgresRepository{db: db}
}

func (r *keyPostgresRepository) Create(ctx context.Context, k *key.Key) error {
	if k.ID == "" {
		k.ID = uuid.NewString()
	}
	k.CreatedAt = time.Now()
	metadata, _ := json.Marshal(k)
	query := `INSERT INTO ops.keys (id, tenant_id, metadata) VALUES ($1, $2, $3) RETURNING created_at`
	return r.db.QueryRowContext(ctx, query, k.ID, k.TenantID, metadata).Scan(&k.CreatedAt)
}

func (r *keyPostgresRepository) GetByID(ctx context.Context, id string) (*key.Key, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM ops.keys WHERE id = $1", id).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("key not found: %w", err)
	}
	var k key.Key
	json.Unmarshal(metadata, &k)
	return &k, nil
}

func (r *keyPostgresRepository) GetByPropertyID(ctx context.Context, propertyID string) ([]*key.Key, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *keyPostgresRepository) Update(ctx context.Context, k *key.Key) error {
	k.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(k)
	_, err := r.db.ExecContext(ctx, "UPDATE ops.keys SET metadata = $1 WHERE id = $2 AND tenant_id = $3", metadata, k.ID, k.TenantID)
	return err
}

func (r *keyPostgresRepository) List(ctx context.Context, tenantID string, propertyID string, status string, limit, offset int64) ([]*key.Key, int64, error) {
	return nil, 0, fmt.Errorf("not implemented in postgres pilot")
}

func (r *keyPostgresRepository) Delete(ctx context.Context, id string) error {
	_, err := r.db.ExecContext(ctx, "DELETE FROM ops.keys WHERE id = $1", id)
	return err
}

type inspectionPostgresRepository struct {
	db *database.PostgresDB
}

func NewInspectionPostgresRepository(db *database.PostgresDB) inspection.Repository {
	return &inspectionPostgresRepository{db: db}
}

func (r *inspectionPostgresRepository) Create(ctx context.Context, i *inspection.Inspection) error {
	if i.ID == "" {
		i.ID = uuid.NewString()
	}
	i.CreatedAt = time.Now()
	metadata, _ := json.Marshal(i)
	query := `INSERT INTO ops.inspections (id, tenant_id, metadata) VALUES ($1, $2, $3) RETURNING created_at`
	return r.db.QueryRowContext(ctx, query, i.ID, i.TenantID, metadata).Scan(&i.CreatedAt)
}

func (r *inspectionPostgresRepository) GetByID(ctx context.Context, id string) (*inspection.Inspection, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM ops.inspections WHERE id = $1", id).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("inspection not found: %w", err)
	}
	var i inspection.Inspection
	json.Unmarshal(metadata, &i)
	return &i, nil
}

func (r *inspectionPostgresRepository) Update(ctx context.Context, i *inspection.Inspection) error {
	i.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(i)
	_, err := r.db.ExecContext(ctx, "UPDATE ops.inspections SET metadata = $1 WHERE id = $2 AND tenant_id = $3", metadata, i.ID, i.TenantID)
	return err
}

func (r *inspectionPostgresRepository) List(ctx context.Context, tenantID string, propertyID string, status string, limit, offset int64) ([]*inspection.Inspection, int64, error) {
	return nil, 0, fmt.Errorf("not implemented in postgres pilot")
}

func (r *inspectionPostgresRepository) Delete(ctx context.Context, id string) error {
	_, err := r.db.ExecContext(ctx, "DELETE FROM ops.inspections WHERE id = $1", id)
	return err
}

type ticketPostgresRepository struct {
	db *database.PostgresDB
}

func NewTicketPostgresRepository(db *database.PostgresDB) ticket.Repository {
	return &ticketPostgresRepository{db: db}
}

func (r *ticketPostgresRepository) Create(ctx context.Context, t *ticket.Ticket) error {
	if t.ID == "" {
		t.ID = uuid.NewString()
	}
	t.CreatedAt = time.Now()
	metadata, _ := json.Marshal(t)
	query := `INSERT INTO ops.tickets (id, tenant_id, metadata) VALUES ($1, $2, $3) RETURNING created_at`
	return r.db.QueryRowContext(ctx, query, t.ID, t.TenantID, metadata).Scan(&t.CreatedAt)
}

func (r *ticketPostgresRepository) GetByID(ctx context.Context, tenantID, id string) (*ticket.Ticket, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM ops.tickets WHERE id = $1 AND tenant_id = $2", id, tenantID).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("ticket not found: %w", err)
	}
	var t ticket.Ticket
	json.Unmarshal(metadata, &t)
	return &t, nil
}

func (r *ticketPostgresRepository) Update(ctx context.Context, t *ticket.Ticket) error {
	t.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(t)
	_, err := r.db.ExecContext(ctx, "UPDATE ops.tickets SET metadata = $1 WHERE id = $2 AND tenant_id = $3", metadata, t.ID, t.TenantID)
	return err
}

func (r *ticketPostgresRepository) List(ctx context.Context, tenantID string, filters ticket.ListFilters) ([]*ticket.Ticket, int64, error) {
	return nil, 0, fmt.Errorf("not implemented in postgres pilot")
}

func (r *ticketPostgresRepository) ListByRequester(ctx context.Context, tenantID, accountID string) ([]*ticket.Ticket, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}
