package repositories

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestPaymentGatewayMigrationSecurityAndIsolationInvariants(t *testing.T) {
	t.Parallel()
	sql := readFinancialMigration(t, "20261229190000_tenant_payment_gateways.sql")

	required := []string{
		"SET LOCAL lock_timeout = '5s';",
		"uq_tenant_gw_provider_env_active",
		"idx_tenant_payment_gateways_default_per_env",
		"uq_tpg_webhook_key_hash_active",
		"uq_tpg_prev_webhook_key_hash_active",
		"trg_tpg_webhook_key_cross_collision",
		"trg_pg_rotations_immutable",
		"trg_charges_block_is_sandbox_change",
		"uq_pwe_claim",
		"octet_length(payload_sanitized::text) <= 4096",
		"uq_pg_pending_actions_open",
		"financial.payment_link_batch_jobs",
		"financial.payment_link_batch_items",
		"chk_sha1_only_pagarme",
		"chk_override_reason",
		"ENABLE ROW LEVEL SECURITY",
		"FORCE ROW LEVEL SECURITY",
		"<> 'cliente'",
		"FROM PUBLIC, anon, authenticated",
		"REVOKE UPDATE, DELETE, TRUNCATE ON TABLE financial.payment_gateway_credential_rotations",
		"FOREIGN KEY (tenant_id, gateway_config_id)",
		"ON DELETE RESTRICT",
		"WHERE deleted_at IS NULL AND is_sandbox = false",
	}
	for _, frag := range required {
		requireMigrationFragment(t, sql, frag)
	}

	// Ensure migrate-rds.sh re-revokes privileges on all 7 new tables after its schema-wide GRANT loop.
	scriptPath := filepath.Join("..", "..", "..", "scripts", "migrate-rds.sh")
	raw, err := os.ReadFile(scriptPath)
	if err != nil {
		t.Fatalf("read migrate-rds.sh: %v", err)
	}
	script := string(raw)
	for _, table := range []string{
		"financial.tenant_payment_gateways",
		"financial.payment_gateway_credential_rotations",
		"financial.payment_webhook_events",
		"financial.payment_gateway_customers",
		"financial.payment_gateway_pending_actions",
		"financial.payment_link_batch_jobs",
		"financial.payment_link_batch_items",
	} {
		if !strings.Contains(script, table) {
			t.Fatalf("scripts/migrate-rds.sh must re-revoke/manage grants for %s", table)
		}
	}
	if strings.Contains(sql, "webhook_key                      text NOT NULL UNIQUE") {
		t.Fatalf("migration must store webhook_key_hash instead of plaintext webhook_key")
	}
}
