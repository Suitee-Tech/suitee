package repositories

import (
	"strings"
	"testing"
)

func TestLeadLookupQuery_CoversCRMLeadsAndDealParties(t *testing.T) {
	t.Parallel()

	tenantScoped := leadLookupQuery(true)
	for _, want := range []string{
		"SELECT DISTINCT lead_id",
		"FROM crm.leads",
		"tenant_id = $1",
		"metadata->>'AccountID' = $2",
		"lower(metadata->>'Email') = lower($3)",
		"FROM deal.deals d",
		"d.tenant_id = $1",
		"p->>'account_id' = $2",
		"lower(COALESCE(p->>'email', '')) = lower($3)",
	} {
		if !strings.Contains(tenantScoped, want) {
			t.Fatalf("tenant-scoped query missing %q:\n%s", want, tenantScoped)
		}
	}

	crossTenant := leadLookupQuery(false)
	for _, want := range []string{
		"SELECT DISTINCT tenant_id, lead_id",
		"metadata->>'AccountID' = $1",
		"lower(metadata->>'Email') = lower($2)",
		"p->>'account_id' = $1",
		"lower(COALESCE(p->>'email', '')) = lower($2)",
	} {
		if !strings.Contains(crossTenant, want) {
			t.Fatalf("cross-tenant scope query missing %q:\n%s", want, crossTenant)
		}
	}
	if strings.Contains(crossTenant, "$3") || strings.Contains(crossTenant, "tenant_id = $1") {
		t.Fatalf("cross-tenant query must not require tenant filter or $3:\n%s", crossTenant)
	}
}
