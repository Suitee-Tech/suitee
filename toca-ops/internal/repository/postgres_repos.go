package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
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
	return r.db.QueryRowContext(ctx, query, m.ID, m.TenantID, string(metadata)).Scan(&m.CreatedAt)
}

func (r *maintenancePostgresRepository) GetByID(ctx context.Context, id string) (*maintenance.MaintenanceTicket, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM ops.maintenance WHERE id = $1 AND deleted_at IS NULL", id).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("maintenance not found: %w", err)
	}
	var m maintenance.MaintenanceTicket
	_ = json.Unmarshal(metadata, &m)
	return &m, nil
}

func (r *maintenancePostgresRepository) Update(ctx context.Context, m *maintenance.MaintenanceTicket) error {
	m.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(m)
	_, err := r.db.ExecContext(ctx, "UPDATE ops.maintenance SET metadata = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3 AND deleted_at IS NULL", string(metadata), m.ID, m.TenantID)
	return err
}

func (r *maintenancePostgresRepository) Delete(ctx context.Context, id string) error {
	_, err := r.db.ExecContext(ctx, "UPDATE ops.maintenance SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL", id)
	return err
}

func (r *maintenancePostgresRepository) List(ctx context.Context, tenantID, status string, limit, offset int64) ([]*maintenance.MaintenanceTicket, int64, error) {
	if limit <= 0 {
		limit = 10
	}
	if offset < 0 {
		offset = 0
	}

	where := []string{"tenant_id = $1", "deleted_at IS NULL"}
	args := []any{tenantID}
	argN := 2
	if status != "" {
		where = append(where, fmt.Sprintf("(metadata->>'status') = $%d", argN))
		args = append(args, status)
		argN++
	}
	whereSQL := "WHERE " + strings.Join(where, " AND ")

	var total int64
	if err := r.db.QueryRowContext(ctx, "SELECT COUNT(1) FROM ops.maintenance "+whereSQL, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	args = append(args, limit, offset)
	query := fmt.Sprintf("SELECT metadata FROM ops.maintenance %s ORDER BY created_at DESC LIMIT $%d OFFSET $%d", whereSQL, argN, argN+1)
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	out := make([]*maintenance.MaintenanceTicket, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, 0, err
		}
		var m maintenance.MaintenanceTicket
		if err := json.Unmarshal(metadata, &m); err != nil {
			return nil, 0, err
		}
		out = append(out, &m)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}

	return out, total, nil
}

func (r *maintenancePostgresRepository) ListByProperty(ctx context.Context, tenantID, propertyID string, limit, offset int64) ([]*maintenance.MaintenanceTicket, int64, error) {
	if limit <= 0 {
		limit = 10
	}
	if offset < 0 {
		offset = 0
	}

	where := []string{"tenant_id = $1", "deleted_at IS NULL", "(metadata->>'property_id') = $2"}
	args := []any{tenantID, propertyID}
	whereSQL := "WHERE " + strings.Join(where, " AND ")

	var total int64
	if err := r.db.QueryRowContext(ctx, "SELECT COUNT(1) FROM ops.maintenance "+whereSQL, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	rows, err := r.db.QueryContext(ctx, `
		SELECT metadata
		FROM ops.maintenance
		`+whereSQL+`
		ORDER BY created_at DESC
		LIMIT $3 OFFSET $4
	`, tenantID, propertyID, limit, offset)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	out := make([]*maintenance.MaintenanceTicket, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, 0, err
		}
		var m maintenance.MaintenanceTicket
		if err := json.Unmarshal(metadata, &m); err != nil {
			return nil, 0, err
		}
		out = append(out, &m)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	return out, total, nil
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
	return r.db.QueryRowContext(ctx, query, k.ID, k.TenantID, string(metadata)).Scan(&k.CreatedAt)
}

func (r *keyPostgresRepository) GetByID(ctx context.Context, id string) (*key.Key, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM ops.keys WHERE id = $1 AND deleted_at IS NULL", id).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("key not found: %w", err)
	}
	var k key.Key
	_ = json.Unmarshal(metadata, &k)
	return &k, nil
}

func (r *keyPostgresRepository) GetByPropertyID(ctx context.Context, propertyID string) ([]*key.Key, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT metadata
		FROM ops.keys
		WHERE deleted_at IS NULL AND (metadata->>'property_id') = $1
		ORDER BY created_at DESC
	`, propertyID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*key.Key, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var k key.Key
		if err := json.Unmarshal(metadata, &k); err != nil {
			return nil, err
		}
		out = append(out, &k)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

func (r *keyPostgresRepository) Update(ctx context.Context, k *key.Key) error {
	k.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(k)
	_, err := r.db.ExecContext(ctx, "UPDATE ops.keys SET metadata = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3 AND deleted_at IS NULL", string(metadata), k.ID, k.TenantID)
	return err
}

func (r *keyPostgresRepository) List(ctx context.Context, tenantID string, propertyID string, status string, limit, offset int64) ([]*key.Key, int64, error) {
	if limit <= 0 {
		limit = 10
	}
	if offset < 0 {
		offset = 0
	}

	where := []string{"tenant_id = $1", "deleted_at IS NULL"}
	args := []any{tenantID}
	argN := 2
	if propertyID != "" {
		where = append(where, fmt.Sprintf("(metadata->>'property_id') = $%d", argN))
		args = append(args, propertyID)
		argN++
	}
	if status != "" {
		where = append(where, fmt.Sprintf("(metadata->>'status') = $%d", argN))
		args = append(args, status)
		argN++
	}
	whereSQL := "WHERE " + strings.Join(where, " AND ")

	var total int64
	if err := r.db.QueryRowContext(ctx, "SELECT COUNT(1) FROM ops.keys "+whereSQL, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	args = append(args, limit, offset)
	query := fmt.Sprintf("SELECT metadata FROM ops.keys %s ORDER BY created_at DESC LIMIT $%d OFFSET $%d", whereSQL, argN, argN+1)
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	out := make([]*key.Key, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, 0, err
		}
		var k key.Key
		if err := json.Unmarshal(metadata, &k); err != nil {
			return nil, 0, err
		}
		out = append(out, &k)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	return out, total, nil
}

func (r *keyPostgresRepository) Delete(ctx context.Context, id string) error {
	_, err := r.db.ExecContext(ctx, "UPDATE ops.keys SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL", id)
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
	return r.db.QueryRowContext(ctx, query, i.ID, i.TenantID, string(metadata)).Scan(&i.CreatedAt)
}

func (r *inspectionPostgresRepository) GetByID(ctx context.Context, id string) (*inspection.Inspection, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM ops.inspections WHERE id = $1 AND deleted_at IS NULL", id).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("inspection not found: %w", err)
	}
	var i inspection.Inspection
	_ = json.Unmarshal(metadata, &i)
	return &i, nil
}

func (r *inspectionPostgresRepository) Update(ctx context.Context, i *inspection.Inspection) error {
	i.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(i)
	_, err := r.db.ExecContext(ctx, "UPDATE ops.inspections SET metadata = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3 AND deleted_at IS NULL", string(metadata), i.ID, i.TenantID)
	return err
}

func (r *inspectionPostgresRepository) List(ctx context.Context, f inspection.ListFilter) ([]*inspection.Inspection, int64, error) {
	limit := f.Limit
	offset := f.Offset
	if limit <= 0 {
		limit = 10
	}
	if offset < 0 {
		offset = 0
	}

	where := []string{"tenant_id = $1", "deleted_at IS NULL"}
	args := []any{f.TenantID}
	argN := 2
	if f.PropertyID != "" {
		where = append(where, fmt.Sprintf("(metadata->>'property_id') = $%d", argN))
		args = append(args, f.PropertyID)
		argN++
	}
	if f.ContractID != "" {
		where = append(where, fmt.Sprintf("(metadata->>'contract_id') = $%d", argN))
		args = append(args, f.ContractID)
		argN++
	}
	if f.Status != "" {
		where = append(where, fmt.Sprintf("(metadata->>'status') = $%d", argN))
		args = append(args, f.Status)
		argN++
	}
	if f.Type != "" {
		where = append(where, fmt.Sprintf("(metadata->>'type') = $%d", argN))
		args = append(args, inspection.NormalizeType(f.Type))
		argN++
	}
	whereSQL := "WHERE " + strings.Join(where, " AND ")

	var total int64
	if err := r.db.QueryRowContext(ctx, "SELECT COUNT(1) FROM ops.inspections "+whereSQL, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	args = append(args, limit, offset)
	query := fmt.Sprintf("SELECT metadata FROM ops.inspections %s ORDER BY created_at DESC LIMIT $%d OFFSET $%d", whereSQL, argN, argN+1)
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	out := make([]*inspection.Inspection, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, 0, err
		}
		var i inspection.Inspection
		if err := json.Unmarshal(metadata, &i); err != nil {
			return nil, 0, err
		}
		out = append(out, &i)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	return out, total, nil
}

func (r *inspectionPostgresRepository) Delete(ctx context.Context, id string) error {
	_, err := r.db.ExecContext(ctx, "UPDATE ops.inspections SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL", id)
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
	return r.db.QueryRowContext(ctx, query, t.ID, t.TenantID, string(metadata)).Scan(&t.CreatedAt)
}

func (r *ticketPostgresRepository) GetByID(ctx context.Context, tenantID, id string) (*ticket.Ticket, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM ops.tickets WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL", id, tenantID).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("ticket not found: %w", err)
	}
	var t ticket.Ticket
	_ = json.Unmarshal(metadata, &t)
	return &t, nil
}

func (r *ticketPostgresRepository) Update(ctx context.Context, t *ticket.Ticket) error {
	t.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(t)
	_, err := r.db.ExecContext(ctx, "UPDATE ops.tickets SET metadata = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3 AND deleted_at IS NULL", string(metadata), t.ID, t.TenantID)
	return err
}

func (r *ticketPostgresRepository) List(ctx context.Context, tenantID string, filters ticket.ListFilters) ([]*ticket.Ticket, int64, error) {
	limit := filters.Limit
	if limit <= 0 {
		limit = 10
	}
	offset := filters.Offset
	if offset < 0 {
		offset = 0
	}

	where := []string{"tenant_id = $1", "deleted_at IS NULL"}
	args := []any{tenantID}
	argN := 2

	if filters.Status != "" {
		where = append(where, fmt.Sprintf("(metadata->>'status') = $%d", argN))
		args = append(args, filters.Status)
		argN++
	}
	if filters.Type != "" {
		where = append(where, fmt.Sprintf("(metadata->>'type') = $%d", argN))
		args = append(args, filters.Type)
		argN++
	}
	if filters.AssigneeID != "" {
		where = append(where, fmt.Sprintf("(metadata->>'assigned_to_id') = $%d", argN))
		args = append(args, filters.AssigneeID)
		argN++
	}
	if filters.RequesterAccountID != "" {
		where = append(where, fmt.Sprintf("(metadata->>'requester_account_id') = $%d", argN))
		args = append(args, filters.RequesterAccountID)
		argN++
	}
	if filters.DealID != "" {
		where = append(where, fmt.Sprintf("(metadata->>'deal_id') = $%d", argN))
		args = append(args, filters.DealID)
		argN++
	}

	whereSQL := "WHERE " + strings.Join(where, " AND ")
	var total int64
	if err := r.db.QueryRowContext(ctx, "SELECT COUNT(1) FROM ops.tickets "+whereSQL, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	args = append(args, limit, offset)
	query := fmt.Sprintf("SELECT metadata FROM ops.tickets %s ORDER BY created_at DESC LIMIT $%d OFFSET $%d", whereSQL, argN, argN+1)
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	out := make([]*ticket.Ticket, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, 0, err
		}
		var t ticket.Ticket
		if err := json.Unmarshal(metadata, &t); err != nil {
			return nil, 0, err
		}
		out = append(out, &t)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	return out, total, nil
}

func (r *ticketPostgresRepository) ListByRequester(ctx context.Context, tenantID, accountID string) ([]*ticket.Ticket, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT metadata
		FROM ops.tickets
		WHERE tenant_id = $1 AND deleted_at IS NULL AND (metadata->>'requester_account_id') = $2
		ORDER BY created_at DESC
	`, tenantID, accountID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*ticket.Ticket, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var t ticket.Ticket
		if err := json.Unmarshal(metadata, &t); err != nil {
			return nil, err
		}
		out = append(out, &t)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}
