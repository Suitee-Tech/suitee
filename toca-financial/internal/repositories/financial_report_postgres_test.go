package repositories

import (
	"strings"
	"testing"
)

func TestCanonicalFinancialStatusSQLContainsCurrentAndLegacyMappings(t *testing.T) {
	t.Parallel()
	expr := canonicalFinancialStatusSQL("entry")
	for _, want := range []string{
		"entry.metadata->>'status'",
		"WHEN 'PAGO' THEN 'PAID'",
		"WHEN 'PARCIALMENTE PAGO' THEN 'PARTIALLY_PAID'",
		"WHEN 'ESTORNADO' THEN 'REVERSED'",
		"WHEN 'COMPLETED' THEN 'COMPLETE'",
	} {
		if !strings.Contains(expr, want) {
			t.Fatalf("canonical status SQL missing %q:\n%s", want, expr)
		}
	}
}

func TestChargePaidAmountUsesAppendOnlyLogBeforeLegacyAggregate(t *testing.T) {
	t.Parallel()
	expr := chargePaidAmountCentsSQL("c")
	if !strings.Contains(expr, "jsonb_array_length") || !strings.Contains(expr, "jsonb_array_elements") {
		t.Fatalf("payment log is not authoritative:\n%s", expr)
	}
	if !strings.Contains(expr, "paid_amount") {
		t.Fatalf("legacy paid_amount fallback missing:\n%s", expr)
	}
}

func TestChargeReceiptSQLEmitsCompensatingReversal(t *testing.T) {
	t.Parallel()
	sql := chargeReceiptLateralSQL("c")
	for _, want := range []string{"SELECT -", "= 'REVERSED'", "c.updated_at", "receipt"} {
		if !strings.Contains(sql, want) {
			t.Fatalf("charge receipt SQL missing %q:\n%s", want, sql)
		}
	}
}

func TestTransactionReversalOriginalIDSQLUsesStableReferenceSuffix(t *testing.T) {
	t.Parallel()
	expr := transactionReversalOriginalIDSQL("tx")
	if !strings.Contains(expr, "tx.metadata->>'description'") || !strings.Contains(expr, `\(ref: ([^)]+)\)$`) {
		t.Fatalf("reversal reference SQL is not anchored to the stable suffix:\n%s", expr)
	}
}
