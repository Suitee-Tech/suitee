// Package tenant_financial_settings models the per-tenant defaults that
// drive the financial pipeline when callers omit explicit values:
//
//   - Late fee % e juros mensais usados pelo delinquency_service quando o
//     contrato não traz overrides.
//   - Dia de vencimento padrão consumido pelo rental_charge_config_service.
//   - % de comissão default (RENT / SALE) consumido pelo
//     event_handler contract.signed quando o deal não carrega commission_pct.
//   - "payout_proof_required" controla o guard da UI de payouts
//     (/financeiro/payouts) — quando true, marcar-pago exige upload de
//     comprovante via /proofs.
//   - "abacate_methods_default" alimenta o checkout do gateway quando o
//     usuário não restringe métodos no momento de criar a charge.
//
// Defaults aplicados em runtime quando a row é ausente (o service Get
// devolve um Settings populado sempre). Não há seed na migration —
// tenants não são enumeráveis dali.
package tenant_financial_settings

import (
	"errors"
	"strings"
	"time"
)

const (
	DefaultLateFeePct        = 2.0
	DefaultMonthlyInterest   = 1.0
	DefaultDueDay            = 10
	DefaultCommissionPctRent = 100.0
	DefaultCommissionPctSale = 6.0
	DefaultCurrency          = "BRL"
	DefaultPayoutProofReqd   = true
	// DefaultAdminFeePct alinha o default ao mercado brasileiro (10%
	// retido pela imobiliária no aluguel). Consumido pelo
	// TransferChargeHook.EnsureMonthlyForChargePaid para descontar a
	// taxa de administração do gross_rent antes do net_amount
	// repassado ao proprietário. Substitui a confusão histórica com
	// contract.commission_pct (que segue exclusivo de comissão de
	// broker — vide event_handler.go).
	DefaultAdminFeePct = 10.0
)

// DefaultAbacateMethods is the most permissive checkout combo we can ship
// safely — Abacate Pay v2 accepts these by default. Operadores que querem
// só PIX ajustam por tenant.
var DefaultAbacateMethods = []string{"PIX", "CARD"}

// Settings represents one tenant's financial defaults. Carry-all struct;
// adding a field here means: (a) update repo scanner, (b) update handler
// PUT body, (c) update FE settings page form.
type Settings struct {
	TenantID                  string    `json:"tenant_id"`
	DefaultLateFeePct         float64   `json:"default_late_fee_pct"`
	DefaultMonthlyInterestPct float64   `json:"default_monthly_interest_pct"`
	DefaultDueDay             int       `json:"default_due_day"`
	DefaultCommissionPctRent  float64   `json:"default_commission_pct_rent"`
	DefaultCommissionPctSale  float64   `json:"default_commission_pct_sale"`
	DefaultCurrency           string    `json:"default_currency"`
	PayoutProofRequired       bool      `json:"payout_proof_required"`
	AbacateMethodsDefault     []string  `json:"abacate_methods_default"`
	// AdminFeePct é o % do aluguel bruto retido pela imobiliária como
	// taxa de administração antes do repasse ao proprietário.
	// Consumido pelo TransferChargeHook.EnsureMonthlyForChargePaid
	// (RENT e SALE). Default DefaultAdminFeePct (10%).
	AdminFeePct float64   `json:"admin_fee_pct"`
	UpdatedBy   string    `json:"updated_by,omitempty"`
	UpdatedAt   time.Time `json:"updated_at"`
}

// New builds a Settings instance populated com os defaults globais. Used
// by the repo Get() fallback (tenant sem row) e por testes.
func New(tenantID string) *Settings {
	return &Settings{
		TenantID:                  tenantID,
		DefaultLateFeePct:         DefaultLateFeePct,
		DefaultMonthlyInterestPct: DefaultMonthlyInterest,
		DefaultDueDay:             DefaultDueDay,
		DefaultCommissionPctRent:  DefaultCommissionPctRent,
		DefaultCommissionPctSale:  DefaultCommissionPctSale,
		DefaultCurrency:           DefaultCurrency,
		PayoutProofRequired:       DefaultPayoutProofReqd,
		AbacateMethodsDefault:     append([]string(nil), DefaultAbacateMethods...),
		AdminFeePct:               DefaultAdminFeePct,
		UpdatedAt:                 time.Now().UTC(),
	}
}

// Validate ensures invariantes que os handlers checam antes de persistir
// um payload vindo do PUT.
func (s *Settings) Validate() error {
	if s == nil {
		return errors.New("settings is nil")
	}
	if strings.TrimSpace(s.TenantID) == "" {
		return errors.New("tenant_id is required")
	}
	if s.DefaultLateFeePct < 0 || s.DefaultLateFeePct > 100 {
		return errors.New("default_late_fee_pct must be between 0 and 100")
	}
	if s.DefaultMonthlyInterestPct < 0 || s.DefaultMonthlyInterestPct > 100 {
		return errors.New("default_monthly_interest_pct must be between 0 and 100")
	}
	if s.DefaultDueDay < 1 || s.DefaultDueDay > 28 {
		// Abacate Pay v2 só aceita day_of_processing 1-28 (mês mais curto:
		// fevereiro), então mantemos o mesmo limite global.
		return errors.New("default_due_day must be between 1 and 28")
	}
	if s.DefaultCommissionPctRent < 0 || s.DefaultCommissionPctRent > 100 {
		return errors.New("default_commission_pct_rent must be between 0 and 100")
	}
	if s.DefaultCommissionPctSale < 0 || s.DefaultCommissionPctSale > 100 {
		return errors.New("default_commission_pct_sale must be between 0 and 100")
	}
	if s.AdminFeePct < 0 || s.AdminFeePct > 100 {
		return errors.New("admin_fee_pct must be between 0 and 100")
	}
	if strings.TrimSpace(s.DefaultCurrency) == "" {
		return errors.New("default_currency is required")
	}
	for _, m := range s.AbacateMethodsDefault {
		switch strings.ToUpper(strings.TrimSpace(m)) {
		case "PIX", "CARD", "BOLETO":
		default:
			return errors.New("invalid abacate method: " + m)
		}
	}
	return nil
}
