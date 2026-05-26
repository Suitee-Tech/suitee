package repository

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-financial/internal/domain/tenant_financial_settings"
)

type tenantFinancialSettingsPostgresRepository struct {
	db *database.PostgresDB
}

// NewTenantFinancialSettingsPostgresRepository devolve o port satisfeito
// para o service. O contrato Repository.Get **nunca retorna ErrNoRows** —
// ausência vira defaults via tenant_financial_settings.New(tenantID).
// Vários callers (delinquency, charge_service, rental_charge_config) pegam
// Get no caminho crítico e não devem precisar lidar com "ausente".
func NewTenantFinancialSettingsPostgresRepository(db *database.PostgresDB) tenant_financial_settings.Repository {
	return &tenantFinancialSettingsPostgresRepository{db: db}
}

func (r *tenantFinancialSettingsPostgresRepository) Get(ctx context.Context, tenantID string) (*tenant_financial_settings.Settings, error) {
	if tenantID == "" {
		return nil, errors.New("tenant_id is required")
	}
	var metadata []byte
	err := r.db.QueryRowContext(ctx,
		`SELECT metadata FROM financial.tenant_financial_settings
		 WHERE tenant_id = $1 AND deleted_at IS NULL`,
		tenantID,
	).Scan(&metadata)
	if errors.Is(err, sql.ErrNoRows) {
		// Tenant sem row → devolve defaults populados. Caller não precisa
		// distinguir "novo tenant" vs. "tenant que aceitou defaults".
		return tenant_financial_settings.New(tenantID), nil
	}
	if err != nil {
		return nil, err
	}
	var s tenant_financial_settings.Settings
	if err := json.Unmarshal(metadata, &s); err != nil {
		return nil, err
	}
	// Defensivo: tenant_id no metadata pode estar fora de sincronia com a
	// coluna — coluna ganha porque é o pivot da query.
	s.TenantID = tenantID
	// Para campos ausentes na primeira gravação (ex: tenants que migrarem
	// versão antiga do payload), preencher com defaults globais.
	fillDefaults(&s)
	return &s, nil
}

func (r *tenantFinancialSettingsPostgresRepository) Upsert(ctx context.Context, s *tenant_financial_settings.Settings) error {
	if s == nil || s.TenantID == "" {
		return errors.New("settings or tenant_id is empty")
	}
	s.UpdatedAt = time.Now().UTC()
	metadata, err := json.Marshal(s)
	if err != nil {
		return err
	}
	_, err = r.db.ExecContext(ctx, `
		INSERT INTO financial.tenant_financial_settings (tenant_id, metadata)
		VALUES ($1, $2)
		ON CONFLICT (tenant_id) DO UPDATE
		   SET metadata = EXCLUDED.metadata,
		       updated_at = NOW()
	`, s.TenantID, string(metadata))
	return err
}

// fillDefaults aplica defaults a um Settings desserializado quando o JSON
// estiver incompleto (ex.: tenants antigos que escreveram versão menor do
// payload). Mantém New(tenantID) como única fonte de verdade dos defaults.
func fillDefaults(s *tenant_financial_settings.Settings) {
	def := tenant_financial_settings.New(s.TenantID)
	if s.DefaultLateFeePct == 0 {
		s.DefaultLateFeePct = def.DefaultLateFeePct
	}
	if s.DefaultMonthlyInterestPct == 0 {
		s.DefaultMonthlyInterestPct = def.DefaultMonthlyInterestPct
	}
	if s.DefaultDueDay == 0 {
		s.DefaultDueDay = def.DefaultDueDay
	}
	if s.DefaultCommissionPctRent == 0 {
		s.DefaultCommissionPctRent = def.DefaultCommissionPctRent
	}
	if s.DefaultCommissionPctSale == 0 {
		s.DefaultCommissionPctSale = def.DefaultCommissionPctSale
	}
	if s.DefaultCurrency == "" {
		s.DefaultCurrency = def.DefaultCurrency
	}
	if len(s.AbacateMethodsDefault) == 0 {
		s.AbacateMethodsDefault = def.AbacateMethodsDefault
	}
}
