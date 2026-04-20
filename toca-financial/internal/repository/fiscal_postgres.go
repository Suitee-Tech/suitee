package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/fiscal"
	"github.com/oginoino/toca/pkg/database"
)

type fiscalPostgresRepository struct {
	db *database.PostgresDB
}

func NewFiscalPostgresRepository(db *database.PostgresDB) *fiscalPostgresRepository {
	return &fiscalPostgresRepository{db: db}
}

func (r *fiscalPostgresRepository) CreateNfse(ctx context.Context, n *fiscal.Nfse) error {
	n.CreatedAt = time.Now()
	metadata, _ := json.Marshal(n)
	query := `INSERT INTO financial.nfse (id, tenant_id, metadata) VALUES ($1, $2, $3) RETURNING created_at`
	return r.db.QueryRowContext(ctx, query, n.ID, n.TenantID, metadata).Scan(&n.CreatedAt)
}

func (r *fiscalPostgresRepository) UpdateNfse(ctx context.Context, n *fiscal.Nfse) error {
	n.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(n)
	_, err := r.db.ExecContext(ctx, "UPDATE financial.nfse SET metadata = $1 WHERE id = $2 AND tenant_id = $3", metadata, n.ID, n.TenantID)
	return err
}

func (r *fiscalPostgresRepository) ListNfse(ctx context.Context, tenantID, status, referenceMonth string, limit, offset int64) ([]*fiscal.Nfse, int64, error) {
	return nil, 0, fmt.Errorf("not implemented in postgres pilot")
}

func (r *fiscalPostgresRepository) CreateDimob(ctx context.Context, d *fiscal.DimobReport) error {
	d.CreatedAt = time.Now()
	metadata, _ := json.Marshal(d)
	query := `INSERT INTO financial.dimob (id, tenant_id, metadata) VALUES ($1, $2, $3) RETURNING created_at`
	return r.db.QueryRowContext(ctx, query, d.ID, d.TenantID, metadata).Scan(&d.CreatedAt)
}

func (r *fiscalPostgresRepository) UpdateDimob(ctx context.Context, d *fiscal.DimobReport) error {
	metadata, _ := json.Marshal(d)
	_, err := r.db.ExecContext(ctx, "UPDATE financial.dimob SET metadata = $1 WHERE id = $2 AND tenant_id = $3", metadata, d.ID, d.TenantID)
	return err
}

func (r *fiscalPostgresRepository) ListDimob(ctx context.Context, tenantID string) ([]*fiscal.DimobReport, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *fiscalPostgresRepository) GetDimobByID(ctx context.Context, tenantID, id string) (*fiscal.DimobReport, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM financial.dimob WHERE id = $1 AND tenant_id = $2", id, tenantID).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("dimob not found: %w", err)
	}
	var d fiscal.DimobReport
	json.Unmarshal(metadata, &d)
	return &d, nil
}

func (r *fiscalPostgresRepository) CreateInforme(ctx context.Context, i *fiscal.Informe) error {
	i.CreatedAt = time.Now()
	metadata, _ := json.Marshal(i)
	query := `INSERT INTO financial.informes (id, tenant_id, metadata) VALUES ($1, $2, $3) RETURNING created_at`
	return r.db.QueryRowContext(ctx, query, i.ID, i.TenantID, metadata).Scan(&i.CreatedAt)
}

func (r *fiscalPostgresRepository) UpdateInforme(ctx context.Context, i *fiscal.Informe) error {
	metadata, _ := json.Marshal(i)
	_, err := r.db.ExecContext(ctx, "UPDATE financial.informes SET metadata = $1 WHERE id = $2 AND tenant_id = $3", metadata, i.ID, i.TenantID)
	return err
}

func (r *fiscalPostgresRepository) ListInformes(ctx context.Context, tenantID string, year int) ([]*fiscal.Informe, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *fiscalPostgresRepository) GetInformeByID(ctx context.Context, tenantID, id string) (*fiscal.Informe, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM financial.informes WHERE id = $1 AND tenant_id = $2", id, tenantID).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("informe not found: %w", err)
	}
	var i fiscal.Informe
	json.Unmarshal(metadata, &i)
	return &i, nil
}

func (r *fiscalPostgresRepository) ListDeadlines(ctx context.Context, tenantID string) ([]*fiscal.FiscalDeadline, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *fiscalPostgresRepository) AddReportHistory(ctx context.Context, h *fiscal.ReportHistory) error {
	return fmt.Errorf("not implemented in postgres pilot")
}

func (r *fiscalPostgresRepository) GetDimobByYear(ctx context.Context, tenantID string, year int) (*fiscal.DimobReport, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *fiscalPostgresRepository) SaveDimob(ctx context.Context, d *fiscal.DimobReport) error {
	return r.UpdateDimob(ctx, d)
}

func (r *fiscalPostgresRepository) SaveNfse(ctx context.Context, n *fiscal.Nfse) error {
	return r.UpdateNfse(ctx, n)
}

func (r *fiscalPostgresRepository) SaveInforme(ctx context.Context, i *fiscal.Informe) error {
	return r.UpdateInforme(ctx, i)
}

func (r *fiscalPostgresRepository) GetCalendar(ctx context.Context, tenantID string, year int) ([]*fiscal.FiscalDeadline, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *fiscalPostgresRepository) SaveReport(ctx context.Context, h *fiscal.ReportHistory) error {
	return fmt.Errorf("not implemented in postgres pilot")
}

func (r *fiscalPostgresRepository) ListReportHistory(ctx context.Context, tenantID string, limit, offset int64) ([]*fiscal.ReportHistory, int64, error) {
	return nil, 0, fmt.Errorf("not implemented in postgres pilot")
}

func (r *fiscalPostgresRepository) GetReportByID(ctx context.Context, id string) (*fiscal.ReportHistory, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *fiscalPostgresRepository) CountChargesByYear(ctx context.Context, tenantID string, year int, t string) (int, float64, error) {
	return 0, 0, fmt.Errorf("not implemented in postgres pilot")
}
