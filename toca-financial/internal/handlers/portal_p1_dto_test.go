package handlers

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/oginoino/toca/pkg/domain/valueobjects"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/transfer"
	service "github.com/oginoino/toca/toca-financial/internal/services"
)

func TestToPortalChargeDTO_StripsInternalFieldsAndAdminFeeLine(t *testing.T) {
	ch := &charge.Charge{
		ID:                "ch-1",
		TenantID:          "t-1",
		OwnerID:           "owner-1",
		LeadID:            "lead-1",
		Type:              charge.TypeRent,
		Amount:            valueobjects.NewMoney(350000),
		TotalAmount:       valueobjects.NewMoney(350000),
		PaymentExternalID: "ext-secret",
		PaymentProvider:   "abacatepay",
		SourceEventID:     "rental.evt",
		AppliedEventIDs:   []string{"ev-1"},
		Payments:          []charge.PaymentEntry{{ID: "pay-1", AmountCents: 350000}},
		RemindersSent:     []charge.ReminderEntry{{SentBy: "op-1", Recipient: "secret@example.com"}},
		LineItems: []charge.LineItem{
			{ID: "li-1", Description: "Aluguel", AmountCents: 315000, SourceType: "rental_base", EconomicOwnerID: "owner-1", RuleVersionID: "rv-1"},
			{ID: "li-2", Description: "Taxa de administração", AmountCents: 35000, SourceType: "rental_bundled_item", SourceID: "admin_fee", EconomicOwnerID: "t-1", RuleVersionID: "rv-1"},
		},
	}

	raw, err := json.Marshal(toPortalChargeDTO(ch))
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	s := string(raw)
	for _, forbidden := range []string{"payment_external_id", "payment_provider", "source_event_id", "applied_event_ids", "reminders_sent", "payments", "economic_owner_id", "rule_version_id", "admin_fee"} {
		if strings.Contains(s, forbidden) {
			t.Fatalf("portal charge DTO leaked %q: %s", forbidden, s)
		}
	}
	if !strings.Contains(s, "li-1") {
		t.Fatalf("expected rental_base line item to remain: %s", s)
	}
}

func TestToPortalTransferDTO_And_StatementDTO_StripInternals(t *testing.T) {
	tr := &transfer.OwnerTransfer{
		ID:                        "tr-1",
		TenantID:                  "t-1",
		OwnerID:                   "owner-1",
		ApprovedBy:                "op-1",
		ProcessedBy:               "op-2",
		ProofURL:                  "https://internal/proof",
		DelinquencyCaseID:         "del-1",
		DelinquencyHoldReason:     "internal reason",
		SettlementJournalSourceID: "j-1",
		History:                   []transfer.HistoryEntry{{Actor: "op-1", Note: "internal"}},
		EconomicBreakdown: &transfer.EconomicBreakdown{
			Flow:                       "RENT",
			GrossCents:                 350000,
			OwnerPayableCents:          315000,
			AdminFeeCents:              35000,
			IntermediationRevenueCents: 50000,
			CommissionFundedCents:      30000,
			AgencyRevenueCents:         20000,
			CommissionPayableCents:     30000,
			PartnerPayableCents:        10000,
			AgencyRetainedCents:        25000,
		},
	}

	raw, err := json.Marshal(toPortalTransferDTO(tr))
	if err != nil {
		t.Fatalf("marshal transfer: %v", err)
	}
	s := string(raw)
	for _, forbidden := range []string{"approved_by", "processed_by", "proof_url", "delinquency_case_id", "delinquency_hold_reason", "settlement_journal_source_id", "history", "agency_revenue_cents", "commission_payable_cents", "partner_payable_cents", "agency_retained_cents"} {
		if strings.Contains(s, forbidden) {
			t.Fatalf("portal transfer DTO leaked %q: %s", forbidden, s)
		}
	}
	for _, required := range []string{"intermediation_revenue_cents", "commission_funded_cents", "owner_payable_cents"} {
		if !strings.Contains(s, required) {
			t.Fatalf("portal transfer DTO missing %q: %s", required, s)
		}
	}

	stmtRaw, err := json.Marshal(toPortalMonthlyStatementDTO(&service.MonthlyStatement{
		OwnerLeadID:                          "owner-1",
		IntermediationAmount:                 100,
		IntermediationCommissionFundedAmount: 60,
		IntermediationOutstandingAmount:      40,
		JournalTotals:                        service.JournalTotals{Revenue: 999, Cash: 999, AccountsReceivable: 999, OwnerPayable: 100},
		Transfers:                            []*service.StatementTransfer{{OwnerTransfer: tr, StatementFlow: "RENT"}},
	}))
	if err != nil {
		t.Fatalf("marshal statement: %v", err)
	}
	if strings.Contains(string(stmtRaw), "journal_totals") || strings.Contains(string(stmtRaw), "proof_url") {
		t.Fatalf("portal statement DTO leaked internal fields: %s", string(stmtRaw))
	}
}
