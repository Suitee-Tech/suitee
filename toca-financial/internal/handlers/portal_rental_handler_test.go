package handlers

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/rental"
)

func TestToPortalRentalView_StripsInternalCommissionAndProviderMetadata(t *testing.T) {
	now := time.Now().UTC()
	r := &rental.Rental{
		ID:                "ren-1",
		TenantID:          "ten-1",
		DealID:            "deal-1",
		ContractID:        "ctr-1",
		PropertyID:        "prop-1",
		TenantLeadID:      "lead-t",
		OwnerLeadID:       "lead-o",
		BrokerID:          "broker-secret",
		StartDate:         now,
		EndDate:           now.AddDate(1, 0, 0),
		MonthlyValueCents: 320000,
		Status:            rental.StatusActive,
		Guarantee: &rental.GuaranteeSummary{
			ID:               "gar-internal-id",
			Type:             "SEGURO_FIANCA",
			LegalCategory:    "SEGURO_FIANCA",
			WorkflowStatus:   "GARANTIA_ATIVA",
			PayoutMode:       "GUARANTEED_PAYOUT",
			ProviderCode:     "porto_internal",
			ProviderName:     "Porto Seguro",
			PolicyOrRef:      "APOLICE-SECRET-999",
			Installments:     12,
			InstallmentCents: 28000,
			CommissionKind:   "UPFRONT",
			CommissionCents:  15000,
		},
		CreatedAt: now,
		UpdatedAt: now,
	}

	view := toPortalRentalView(r)
	raw, err := json.Marshal(view)
	if err != nil {
		t.Fatalf("marshal portal rental view: %v", err)
	}
	payload := string(raw)
	for _, forbidden := range []string{
		"commission_cents",
		"commission_kind",
		"15000",
		"policy_or_ref",
		"APOLICE-SECRET-999",
		"provider_code",
		"porto_internal",
		"payout_mode",
		"GUARANTEED_PAYOUT",
		"broker-secret",
		"gar-internal-id",
	} {
		if strings.Contains(payload, forbidden) {
			t.Fatalf("portal rental payload leaked %q: %s", forbidden, payload)
		}
	}
	if !strings.Contains(payload, "Porto Seguro") || !strings.Contains(payload, "SEGURO_FIANCA") {
		t.Fatalf("expected public guarantee info preserved: %s", payload)
	}
}
