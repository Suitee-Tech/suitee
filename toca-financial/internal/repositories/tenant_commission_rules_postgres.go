package repositories

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-financial/internal/domain/commission"
)

// TenantCommissionRulesRepository é o port consumido pelo
// commission_rules_service. Definido localmente (e não em domain/commission)
// para preservar a separação atual: o pacote `commission` só carrega
// regras e cálculo puro; persistência fica no service layer.
type TenantCommissionRulesRepository interface {
	List(ctx context.Context, tenantID string) ([]commission.Rule, error)
	Upsert(ctx context.Context, tenantID string, rules []commission.Rule) error
}

// DealTypeCommissionRulesRepository estende TenantCommissionRulesRepository com
// suporte por tipo de negócio (SALE/RENT) usando o mesmo JSONB `metadata`, sem
// exigir migration SQL. Implementada pelo repositório Postgres.
type DealTypeCommissionRulesRepository interface {
	ListForDealType(ctx context.Context, tenantID, dealType string) ([]commission.Rule, error)
	UpsertForDealType(ctx context.Context, tenantID, dealType string, rules []commission.Rule) error
}

type ruleMetadataPayload struct {
	DefaultPercentage float64   `json:"default_percentage"`
	RentPercentage    float64   `json:"rent_percentage"`
	RentConfigured    bool      `json:"rent_configured"`
	UpdatedAt         time.Time `json:"updated_at"`
}

type tenantCommissionRulesPostgresRepository struct {
	db *database.PostgresDB
}

func NewTenantCommissionRulesPostgresRepository(db *database.PostgresDB) TenantCommissionRulesRepository {
	return &tenantCommissionRulesPostgresRepository{db: db}
}

func (r *tenantCommissionRulesPostgresRepository) List(ctx context.Context, tenantID string) ([]commission.Rule, error) {
	return r.ListForDealType(ctx, tenantID, commission.DealTypeSale)
}

func (r *tenantCommissionRulesPostgresRepository) ListForDealType(ctx context.Context, tenantID, dealType string) ([]commission.Rule, error) {
	if tenantID == "" {
		return nil, errors.New("tenant_id is required")
	}
	normalized := commission.NormalizeDealType(dealType)
	rows, err := r.db.Query(ctx, `
		SELECT role, metadata
		FROM financial.tenant_commission_rules
		WHERE tenant_id = $1 AND deleted_at IS NULL
	`, tenantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]commission.Rule, 0)
	for rows.Next() {
		var role string
		var metadata []byte
		if err := rows.Scan(&role, &metadata); err != nil {
			return nil, err
		}
		// metadata shape (backward-compatible with migration 20260510120200):
		//   {
		//     "default_percentage": float,   // SALE
		//     "rent_percentage": float,      // RENT (only used when rent_configured=true)
		//     "rent_configured": bool,       // RENT explicit save flag
		//     "updated_at": rfc3339
		//   }
		var payload ruleMetadataPayload
		if err := json.Unmarshal(metadata, &payload); err != nil {
			return nil, err
		}
		if normalized == commission.DealTypeRent {
			// Locação ainda não configurada explicitamente → omite a linha para
			// que o service devolva DefaultRentPercentages (100% fechamento).
			if !payload.RentConfigured {
				continue
			}
			out = append(out, commission.Rule{
				TenantID:          tenantID,
				DealType:          commission.DealTypeRent,
				Role:              commission.Role(role),
				DefaultPercentage: payload.RentPercentage,
				UpdatedAt:         payload.UpdatedAt,
			})
			continue
		}
		out = append(out, commission.Rule{
			TenantID:          tenantID,
			DealType:          commission.DealTypeSale,
			Role:              commission.Role(role),
			DefaultPercentage: payload.DefaultPercentage,
			UpdatedAt:         payload.UpdatedAt,
		})
	}
	return out, rows.Err()
}

// Upsert substitui o conjunto de regras SALE do tenant numa única transação,
// preservando eventual configuração de RENT no mesmo JSONB `metadata`.
func (r *tenantCommissionRulesPostgresRepository) Upsert(ctx context.Context, tenantID string, rules []commission.Rule) error {
	return r.UpsertForDealType(ctx, tenantID, commission.DealTypeSale, rules)
}

// UpsertForDealType substitui as regras do `dealType` informado (SALE ou RENT)
// numa única transação sem sobrescrever o outro tipo de negócio.
func (r *tenantCommissionRulesPostgresRepository) UpsertForDealType(ctx context.Context, tenantID, dealType string, rules []commission.Rule) error {
	if tenantID == "" {
		return errors.New("tenant_id is required")
	}
	normalized := commission.NormalizeDealType(dealType)
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	// Carrega o metadata atual (incluindo linhas soft-deleted) para preservar
	// o outro tipo de negócio no upsert por (tenant_id, role).
	existing := make(map[commission.Role]ruleMetadataPayload)
	rows, err := tx.QueryContext(ctx, `
		SELECT role, metadata
		FROM financial.tenant_commission_rules
		WHERE tenant_id = $1
		FOR UPDATE
	`, tenantID)
	if err != nil {
		return err
	}
	for rows.Next() {
		var role string
		var raw []byte
		if err := rows.Scan(&role, &raw); err != nil {
			_ = rows.Close()
			return err
		}
		var payload ruleMetadataPayload
		if len(raw) > 0 {
			if err := json.Unmarshal(raw, &payload); err != nil {
				_ = rows.Close()
				return err
			}
		}
		existing[commission.Role(role)] = payload
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return err
	}
	_ = rows.Close()

	now := time.Now().UTC()

	// Soft-delete apenas quando salvando SALE (preserva RENT caso alguma role
	// seja removida); como o service sempre envia todas as 6 roles, as linhas
	// continuam ativas com deleted_at = NULL.
	if normalized == commission.DealTypeSale {
		if _, err := tx.ExecContext(ctx, `
			UPDATE financial.tenant_commission_rules
			   SET deleted_at = NOW()
			 WHERE tenant_id = $1 AND deleted_at IS NULL
		`, tenantID); err != nil {
			return err
		}
	}

	for _, rule := range rules {
		prev, hadPrev := existing[rule.Role]
		payload := map[string]any{
			"default_percentage": prev.DefaultPercentage,
			"updated_at":         now.Format(time.RFC3339),
		}
		if normalized == commission.DealTypeRent {
			if !hadPrev {
				// Não cria linha de SALE zerada por acidente quando a imobiliária
				// personaliza primeiro a distribuição de locação.
				payload["default_percentage"] = commission.DefaultPercentages[rule.Role]
			}
			payload["rent_percentage"] = rule.DefaultPercentage
			payload["rent_configured"] = true
		} else {
			payload["default_percentage"] = rule.DefaultPercentage
			if prev.RentConfigured {
				payload["rent_percentage"] = prev.RentPercentage
				payload["rent_configured"] = true
			}
		}
		metadata, err := json.Marshal(payload)
		if err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO financial.tenant_commission_rules (tenant_id, role, metadata)
			VALUES ($1, $2, $3)
			ON CONFLICT (tenant_id, role) DO UPDATE
			   SET metadata = EXCLUDED.metadata,
			       deleted_at = NULL,
			       updated_at = NOW()
		`, tenantID, string(rule.Role), string(metadata)); err != nil {
			return err
		}
	}
	return tx.Commit()
}
