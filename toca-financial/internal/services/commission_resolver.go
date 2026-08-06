package services

import (
	"fmt"
	"math"
	"strings"

	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-financial/internal/domain/commission"
	"github.com/oginoino/toca/toca-financial/internal/domain/tenant_financial_settings"
)

// CommissionPlanInput contains every value needed to resolve a commission
// projection. It deliberately has no repositories or services so the same
// calculation can be reused by previews and write-side event handlers.
type CommissionPlanInput struct {
	DealType             string
	DealValue            float64
	CommissionPct        float64
	BrokerParticipations []contracts.BrokerParticipation
	Rules                []commission.Rule
	TenantSettings       *tenant_financial_settings.Settings
}

// ResolvedCommissionShare is the canonical percentage/amount pair for one
// beneficiary. Ledger transactions, Commission entities, previews and payouts
// must consume these resolved values instead of reinterpreting the raw event.
type ResolvedCommissionShare struct {
	BrokerID   string
	Role       string
	Percentage float64
	Amount     float64
}

// ResolvedCommissionPlan is the canonical result of commission resolution for
// a deal snapshot. Once populated in the contract pipeline it is shared as a
// single snapshot. Amounts remain in major currency units because Transaction
// and Commission currently persist floats; cent-based consumers round only at
// their boundary.
type ResolvedCommissionPlan struct {
	CommissionPct     float64
	TotalAmount       float64
	RetainedPercentage float64
	RetainedAmount     float64
	Shares             []ResolvedCommissionShare
}

// ResolveCommissionPercentage applies the tenant default only when the deal
// did not provide a percentage. This is the shared rule used by both preview
// and contract.signed materialization.
func ResolveCommissionPercentage(dealType string, configuredPct float64, settings *tenant_financial_settings.Settings) float64 {
	if configuredPct != 0 || settings == nil {
		return configuredPct
	}
	if isRentalDealType(dealType) {
		return settings.DefaultCommissionPctRent
	}
	return settings.DefaultCommissionPctSale
}

// ResolveCommissionPlan turns raw deal/event values into the single snapshot
// consumed by every downstream financial representation. It is intentionally
// pure: no repository reads, logging, audit writes or mutation of the input.
func ResolveCommissionPlan(in CommissionPlanInput) (ResolvedCommissionPlan, error) {
	pct := ResolveCommissionPercentage(in.DealType, in.CommissionPct, in.TenantSettings)
	if math.IsNaN(in.DealValue) || math.IsInf(in.DealValue, 0) || in.DealValue < 0 {
		return ResolvedCommissionPlan{}, fmt.Errorf("invalid deal value")
	}
	if math.IsNaN(pct) || math.IsInf(pct, 0) || pct < 0 || pct > 100 {
		return ResolvedCommissionPlan{}, fmt.Errorf("commission percentage must be between 0 and 100")
	}
	total := in.DealValue * (pct / 100)
	shares := make([]ResolvedCommissionShare, 0, len(in.BrokerParticipations))
	seen := make(map[string]struct{}, len(in.BrokerParticipations))
	var distributedPct float64
	var retainedPct float64
	for _, bp := range in.BrokerParticipations {
		brokerID := strings.TrimSpace(bp.BrokerID)
		role := commission.Role(strings.ToLower(strings.TrimSpace(bp.Role)))
		if !isKnownCommissionRole(role) {
			return ResolvedCommissionPlan{}, fmt.Errorf("invalid commission role: %s", bp.Role)
		}
		if role != commission.RoleImobiliaria && brokerID == "" {
			return ResolvedCommissionPlan{}, fmt.Errorf("broker_id is required for role %s", role)
		}
		key := brokerID + "\x1f" + string(role)
		if _, duplicate := seen[key]; duplicate {
			return ResolvedCommissionPlan{}, fmt.Errorf("duplicate commission participant for broker %q and role %s", brokerID, role)
		}
		seen[key] = struct{}{}

		sharePct := bp.Percentage
		if math.IsNaN(sharePct) || math.IsInf(sharePct, 0) || sharePct < 0 || sharePct > 100 {
			return ResolvedCommissionPlan{}, fmt.Errorf("participant percentage must be between 0 and 100")
		}
		if sharePct == 0 {
			sharePct = commission.PercentageFor(in.Rules, role)
		}
		if role == commission.RoleImobiliaria {
			retainedPct += sharePct
			distributedPct += sharePct
			continue
		}
		distributedPct += sharePct
		shares = append(shares, ResolvedCommissionShare{
			BrokerID:   brokerID,
			Role:       string(role),
			Percentage: sharePct,
			Amount:     total * (sharePct / 100),
		})
	}
	if len(in.BrokerParticipations) > 0 && math.Abs(distributedPct-100) > 0.02 {
		return ResolvedCommissionPlan{}, fmt.Errorf("commission distribution must sum to 100%%: got %.2f%%", distributedPct)
	}

	return ResolvedCommissionPlan{
		CommissionPct:      pct,
		TotalAmount:        total,
		RetainedPercentage: retainedPct,
		RetainedAmount:     total * (retainedPct / 100),
		Shares:             shares,
	}, nil
}

func isKnownCommissionRole(role commission.Role) bool {
	switch role {
	case commission.RoleCaptador,
		commission.RoleCoCaptador,
		commission.RoleVisitador,
		commission.RoleAtendente,
		commission.RoleFechamento,
		commission.RoleImobiliaria:
		return true
	default:
		return false
	}
}
