package main

import "testing"

func TestScanFileEnforcesTenantPredicateOnWrites(t *testing.T) {
	bad := `package repo
func UpdateLeadBad() string {
	return "UPDATE deal.deals SET status = 'CLOSED' WHERE id = $1"
}
`
	if got := scanFile("deal_postgres.go", bad); len(got) != 1 || got[0].Table != "deal.deals" {
		t.Fatalf("expected 1 violation for unscoped UPDATE, got %+v", got)
	}

	good := `package repo
func UpdateLeadGood() string {
	return "UPDATE deal.deals SET status = 'CLOSED' WHERE id = $1 AND tenant_id = $2"
}
`
	if got := scanFile("deal_postgres.go", good); len(got) != 0 {
		t.Fatalf("expected scoped UPDATE to pass, got %+v", got)
	}

	exempt := `package repo
func UpdateOutbox() string {
	return "UPDATE events.outbox_events SET status = 'PUBLISHED' WHERE id = $1"
}
`
	if got := scanFile("outbox.go", exempt); len(got) != 0 {
		t.Fatalf("expected exempt table to pass, got %+v", got)
	}
}
