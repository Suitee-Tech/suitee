package repositories

import (
	"strings"
	"testing"
)

func TestManagedBillMigrationDefinesNormalizedTenantSafeLifecycle(t *testing.T) {
	t.Parallel()
	migration := readFinancialMigration(t, "20260820234459_create_financial_managed_bills.sql")

	for _, fragment := range []string{
		"CREATE TABLE IF NOT EXISTS financial.managed_bills",
		"CREATE UNIQUE INDEX IF NOT EXISTS uq_finance_charges_tenant_id_id",
		"FOREIGN KEY (tenant_id, source_transfer_id)",
		"REFERENCES financial.transfers (tenant_id, id)",
		"FOREIGN KEY (tenant_id, source_charge_id)",
		"REFERENCES financial.charges (tenant_id, id)",
		"CREATE UNIQUE INDEX IF NOT EXISTS uq_finance_managed_bills_source_key",
		"ON financial.managed_bills (tenant_id, source_key)",
		"CREATE UNIQUE INDEX IF NOT EXISTS uq_finance_managed_bills_transfer_item",
		"ON financial.managed_bills (tenant_id, source_transfer_id, charge_item_id)",
		"amount_cents        BIGINT      NOT NULL CHECK (amount_cents > 0)",
		"currency            TEXT        NOT NULL DEFAULT 'BRL' CHECK (currency = 'BRL')",
		"status IN ('RESERVED', 'APPROVED', 'PAID', 'RECONCILED', 'CANCELLED')",
		"version             BIGINT      NOT NULL DEFAULT 1 CHECK (version > 0)",
		"jsonb_typeof(evidence) = 'array'",
		"jsonb_typeof(history) = 'array'",
		"CREATE INDEX IF NOT EXISTS idx_finance_managed_bills_tenant_status_due",
		"ON financial.managed_bills (tenant_id, status, due_date, id)",
		"CREATE INDEX IF NOT EXISTS idx_finance_managed_bills_tenant_contract_competence",
		"ON financial.managed_bills (tenant_id, contract_id, competence_month, created_at DESC)",
	} {
		requireMigrationFragment(t, migration, fragment)
	}
}

func TestManagedBillMigrationEnforcesCASImmutableHistoryAndLifecycle(t *testing.T) {
	t.Parallel()
	migration := readFinancialMigration(t, "20260820234459_create_financial_managed_bills.sql")

	for _, fragment := range []string{
		"CREATE OR REPLACE FUNCTION financial.guard_managed_bill_insert()",
		"managed bill must be inserted as RESERVED version 1",
		"managed bill lifecycle milestones must be empty on insert",
		"managed bill initial history is invalid",
		"CREATE TRIGGER trg_guard_managed_bill_insert",
		"CREATE OR REPLACE FUNCTION financial.guard_managed_bill_update()",
		"NEW.source_key IS DISTINCT FROM OLD.source_key",
		"NEW.amount_cents IS DISTINCT FROM OLD.amount_cents",
		"NEW.owner_id IS DISTINCT FROM OLD.owner_id",
		"NEW.due_date IS DISTINCT FROM OLD.due_date",
		"managed bill economic attributes are immutable",
		"NEW.version IS DISTINCT FROM OLD.version + 1",
		"OLD.status = 'RESERVED' AND NEW.status IN ('APPROVED', 'CANCELLED')",
		"OLD.status = 'APPROVED' AND NEW.status IN ('PAID', 'CANCELLED')",
		"OLD.status = 'PAID' AND NEW.status = 'RECONCILED'",
		"managed bill approval milestone is write-once",
		"managed bill payment milestone is write-once",
		"managed bill reconciliation milestone is write-once",
		"managed bill lifecycle milestones are write-once",
		"managed bill updated_at must be monotonic",
		"managed bill history must append exactly one entry",
		"managed bill history entries are immutable",
		"managed bill history version must match row version",
		"managed bill evidence is append-only",
		"managed bill evidence entries are immutable",
		"CREATE TRIGGER trg_guard_managed_bill_update",
	} {
		requireMigrationFragment(t, migration, fragment)
	}
}

func TestManagedBillMigrationHasTenantRLSWithoutDeletePolicy(t *testing.T) {
	t.Parallel()
	migration := readFinancialMigration(t, "20260820234459_create_financial_managed_bills.sql")

	for _, fragment := range []string{
		"ALTER TABLE financial.managed_bills ENABLE ROW LEVEL SECURITY",
		"CREATE POLICY tenant_isolation_select ON financial.managed_bills",
		"FOR SELECT TO authenticated",
		"CREATE POLICY tenant_isolation_insert ON financial.managed_bills",
		"FOR INSERT TO authenticated",
		"CREATE POLICY tenant_isolation_update ON financial.managed_bills",
		"FOR UPDATE TO authenticated",
		"(SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id'",
		"REVOKE DELETE ON financial.managed_bills FROM authenticated",
	} {
		requireMigrationFragment(t, migration, fragment)
	}
	if strings.Contains(strings.ToUpper(migration), "FOR DELETE TO AUTHENTICATED") {
		t.Fatal("managed bill lifecycle must not expose a DELETE policy")
	}
}
