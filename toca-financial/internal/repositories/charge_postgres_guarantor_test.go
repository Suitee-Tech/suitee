package repositories

import (
	"strings"
	"testing"
)

func TestInternalChargesRoleWhere_GuarantorIsFailClosedByIdentity(t *testing.T) {
	where := internalChargesRoleWhere("guarantor")
	if !strings.Contains(where, "GUARANTEE_ACTIVATED") {
		t.Fatalf("expected GUARANTEE_ACTIVATED check, got %s", where)
	}
	if !strings.Contains(where, "guarantor_id") || !strings.Contains(where, "guarantor_ids") {
		t.Fatalf("expected explicit guarantor_id/guarantor_ids binding against $3, got %s", where)
	}
	if !strings.Contains(where, "= ANY($3)") {
		t.Fatalf("expected caller identity match = ANY($3), got %s", where)
	}
	if whereFiador := internalChargesRoleWhere("fiador"); whereFiador != where {
		t.Fatalf("expected fiador to match guarantor predicate")
	}
}

func TestInternalChargesRoleWhere_OwnerAndTenantUnchanged(t *testing.T) {
	if got := internalChargesRoleWhere("owner"); got != "(metadata->>'owner_id') = ANY($3)" {
		t.Fatalf("unexpected owner predicate: %s", got)
	}
	if got := internalChargesRoleWhere("tenant"); !strings.Contains(got, "tenant_party_id") {
		t.Fatalf("unexpected tenant predicate: %s", got)
	}
}
