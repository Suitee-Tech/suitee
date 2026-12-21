package deal

import "testing"

func TestResolvePartyCriterionRequirement_SpouseInheritanceAndOverrides(t *testing.T) {
	policy := DefaultAnalysisPolicy()
	sale := &Deal{
		Type: TypeSale,
		Parties: []Party{
			{ID: "owner-1", Role: PartyRoleOwner, IsPrimary: true},
			{ID: "owner-spouse", Role: PartyRoleSpouse, SpouseOfPartyID: "owner-1"},
			{ID: "buyer-1", Role: PartyRoleBuyer, IsPrimary: true},
			{ID: "buyer-pj", Role: PartyRoleBuyer, Kind: PartyKindCompany, Document: "12345678000199"},
			{ID: "orphan-spouse", Role: PartyRoleSpouse},
		},
	}

	if got := ResolvePartyCriterionRequirement(sale, &sale.Parties[0], "cnd", policy); got != "required" {
		t.Fatalf("SALE owner cnd = %s, want required", got)
	}
	if got := ResolvePartyCriterionRequirement(sale, &sale.Parties[1], "cnd", policy); got != "required" {
		t.Fatalf("SALE owner spouse must inherit cnd=required, got %s", got)
	}
	if got := ResolvePartyCriterionRequirement(sale, &sale.Parties[1], "score", policy); got != "optional" {
		t.Fatalf("SALE owner spouse must inherit score=optional, got %s", got)
	}
	if got := ResolvePartyCriterionRequirement(sale, &sale.Parties[3], "score", policy); got != "optional" {
		t.Fatalf("PJ buyer score must be optional, got %s", got)
	}
	if got := ResolvePartyCriterionRequirement(sale, &sale.Parties[4], "legal_opinion", policy); got != "required" {
		t.Fatalf("orphan spouse fallback = %s, want required", got)
	}

	// Principal override propagates to linked spouse unless spouse overrides explicitly.
	sale.AnalysisOverrides = map[string]map[string]string{
		"owner-1": {"score": "required"},
	}
	if got := ResolvePartyCriterionRequirement(sale, &sale.Parties[1], "score", policy); got != "required" {
		t.Fatalf("spouse should inherit principal override score=required, got %s", got)
	}

	sale.AnalysisOverrides["owner-spouse"] = map[string]string{"score": "optional"}
	if got := ResolvePartyCriterionRequirement(sale, &sale.Parties[1], "score", policy); got != "optional" {
		t.Fatalf("explicit spouse override should win, got %s", got)
	}
}

func TestDeriveDueDiligenceStatusForParty_OptionalAndRejected(t *testing.T) {
	policy := DefaultAnalysisPolicy()
	rent := &Deal{
		Type: TypeRent,
		Parties: []Party{
			{ID: "tenant-1", Role: PartyRoleTenant, IsPrimary: true},
			{ID: "tenant-spouse", Role: PartyRoleSpouse, SpouseOfPartyID: "tenant-1"},
			{ID: "owner-1", Role: PartyRoleOwner, IsPrimary: true},
		},
	}

	// Tenant needs score + legal_opinion + income (CND is optional).
	_, status, err := rent.UpdatePartyDueDiligenceCriterionWithPolicy("tenant-1", "score", "approved", "u1", "", policy)
	if err != nil || status != "PENDING" {
		t.Fatalf("after score only: status=%s err=%v, want PENDING", status, err)
	}
	_, status, err = rent.UpdatePartyDueDiligenceCriterionWithPolicy("tenant-1", "legal_opinion", "approved", "u1", "", policy)
	if err != nil || status != "PENDING" {
		t.Fatalf("after legal_opinion: status=%s err=%v, want PENDING", status, err)
	}
	_, status, err = rent.UpdatePartyDueDiligenceCriterionWithPolicy("tenant-1", "income", "waived", "u1", "", policy)
	if err != nil || status != "APPROVED" {
		t.Fatalf("waived required + optional cnd empty should be APPROVED, got %s err=%v", status, err)
	}

	// Optional criterion rejected MUST reject the party!
	_, status, err = rent.UpdatePartyDueDiligenceCriterionWithPolicy("tenant-1", "cnd", "rejected", "u1", "", policy)
	if err != nil || status != "REJECTED" {
		t.Fatalf("rejected optional cnd must be REJECTED, got %s err=%v", status, err)
	}

	// Owner in RENT only requires legal_opinion.
	_, status, err = rent.UpdatePartyDueDiligenceCriterionWithPolicy("owner-1", "legal_opinion", "approved", "u1", "", policy)
	if err != nil || status != "APPROVED" {
		t.Fatalf("RENT owner with legal_opinion approved should be APPROVED, got %s err=%v", status, err)
	}

	// Spouse inherits tenant's rules (score + legal_opinion + income required).
	_, status, err = rent.UpdatePartyDueDiligenceCriterionWithPolicy("tenant-spouse", "legal_opinion", "approved", "u1", "", policy)
	if err != nil || status != "PENDING" {
		t.Fatalf("RENT tenant spouse with only legal_opinion should be PENDING, got %s err=%v", status, err)
	}
}
