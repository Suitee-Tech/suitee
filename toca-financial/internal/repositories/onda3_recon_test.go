package repositories

import "testing"

func TestReconciliationFindings_AllowsPartialReversedAndCancelledTx(t *testing.T) {
	chargeFindings := chargePaymentConsistencyFindings(chargePaymentState{
		ID:                  "chg-partial-rev",
		Status:              "REVERSED",
		TotalCents:          100000,
		LegacyPaidCents:     40000,
		PaymentsSumCents:    40000,
		EffectivePaidCents:  40000,
		PaymentCount:        1,
		HasLegacyPaidAmount: true,
	})
	if len(chargeFindings) != 0 {
		t.Fatalf("expected 0 findings for partial REVERSED charge, got %+v", chargeFindings)
	}

	txFindings := transactionConsistencyFindings(transactionReversalState{
		ID:         "tx-cancelled",
		Type:       "despesa",
		Status:     "CANCELLED",
		ValueCents: 25000,
	})
	if len(txFindings) != 0 {
		t.Fatalf("expected 0 findings for CANCELLED transaction, got %+v", txFindings)
	}
}
