package services

import (
	"testing"

	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
)

func TestPortalChargeLookupContext_ResolvesGuarantorRole(t *testing.T) {
	d := &deal.Deal{
		ID:       "deal-g",
		TenantID: "tenant-1",
		Type:     deal.TypeRent,
		Parties: []deal.Party{
			{
				ID:        "party-fiador",
				LeadID:    "lead-fiador",
				AccountID: "acc-fiador",
				Email:     "fiador@example.com",
				Role:      deal.PartyRoleGuarantor,
			},
		},
	}

	_, role := portalChargeLookupContext(d, "acc-fiador", "fiador@example.com")
	if role != "guarantor" {
		t.Fatalf("expected role 'guarantor', got %q", role)
	}
}
