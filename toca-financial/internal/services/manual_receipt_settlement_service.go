package services

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-financial/internal/domain/journal"
	"github.com/oginoino/toca/toca-financial/internal/domain/transaction"
)

type manualReceiptDealLookup interface {
	GetDeal(ctx context.Context, tenantID, dealID string) (*clients.DealDTO, error)
}

// ManualReceiptSettlementService resolves the authoritative owner/property of
// a manual SALE receipt and delegates idempotent transfer creation. It runs in
// TransactionService's settlement transaction, so the cash baixa and owner
// obligation commit or roll back together.
type ManualReceiptSettlementService struct {
	transfers *TransferService
	deals     manualReceiptDealLookup
	journal   *JournalService
}

func NewManualReceiptSettlementService(transfers *TransferService, deals manualReceiptDealLookup) *ManualReceiptSettlementService {
	return &ManualReceiptSettlementService{transfers: transfers, deals: deals}
}

func (s *ManualReceiptSettlementService) WithJournalService(journalService *JournalService) *ManualReceiptSettlementService {
	s.journal = journalService
	return s
}

func (s *ManualReceiptSettlementService) EnsureForSettledReceipt(ctx context.Context, receipt *transaction.Transaction) error {
	if receipt == nil || receipt.EconomicBreakdown == nil || receipt.EconomicBreakdown.Flow != "sale" {
		return nil
	}
	if s == nil || s.transfers == nil || s.deals == nil || s.journal == nil {
		return errors.New("manual receipt settlement dependencies are not configured")
	}
	dealID := strings.TrimSpace(receipt.DealID)
	if dealID == "" {
		return errors.New("manual sale receipt has no source deal")
	}
	deal, err := s.deals.GetDeal(ctx, receipt.TenantID, dealID)
	if err != nil {
		return fmt.Errorf("load source deal %s: %w", dealID, err)
	}
	if deal == nil || !isSaleDealType(deal.Type) {
		return errors.New("manual receipt source deal is not a sale")
	}
	if deal.TenantID != "" && deal.TenantID != receipt.TenantID {
		return errors.New("manual receipt source deal belongs to another tenant")
	}
	entry, err := newManualSaleReceiptJournalEntry(receipt, deal.OwnerID)
	if err != nil {
		return err
	}
	if _, err := s.journal.CreateCanonicalWithSourceEventID(ctx, manualSaleReceiptJournalSourceID(receipt), entry); err != nil {
		return fmt.Errorf("post manual sale receipt journal: %w", err)
	}
	_, _, err = s.transfers.EnsureForManualSaleReceipt(ctx, receipt, deal.OwnerID, deal.PropertyID)
	return err
}

func manualSaleReceiptJournalSourceID(receipt *transaction.Transaction) string {
	if receipt == nil {
		return ""
	}
	return events.DeriveNotificationID("manual_sale_receipt.payment", receipt.TenantID, receipt.ID)
}

func newManualSaleReceiptJournalEntry(receipt *transaction.Transaction, ownerID string) (*journal.Entry, error) {
	if receipt == nil || receipt.EconomicBreakdown == nil {
		return nil, errors.New("manual sale receipt economic breakdown is required")
	}
	if err := validateManualReceiptBreakdown(receipt); err != nil {
		return nil, err
	}
	b := receipt.EconomicBreakdown
	cashCents := b.GrossCents - b.DiscountCents
	if cashCents <= 0 {
		return nil, errors.New("manual sale receipt cash amount must be positive")
	}
	legs := []journal.Leg{{Account: journal.AccountCash, Direction: journal.Debit, AmountCents: cashCents}}
	appendCredit := func(account journal.Account, amount int64, beneficiary string) {
		if amount <= 0 {
			return
		}
		legs = append(legs, journal.Leg{
			Account: account, Direction: journal.Credit, AmountCents: amount, BeneficiaryPartyID: strings.TrimSpace(beneficiary),
		})
	}
	appendCredit(journal.AccountOwnerPayable, b.OwnerPayableCents, ownerID)
	appendCredit(journal.AccountCommissionPayable, b.CommissionPayableCents, "")
	appendCredit(journal.AccountPartnerPayable, b.PartnerPayableCents, "")
	appendCredit(journal.AccountRevenue, b.AgencyRetainedCents, receipt.TenantID)
	settledAt := receipt.Date
	if receipt.PaymentDate != nil && !receipt.PaymentDate.IsZero() {
		settledAt = *receipt.PaymentDate
	}
	settledAt = settledAt.UTC().Truncate(time.Microsecond)
	entry, err := journal.New(receipt.TenantID, receipt.ContractID, "Recebimento manual da venda "+receipt.ID, settledAt, legs)
	if err != nil {
		return nil, err
	}
	entry.OperationID = receipt.ID
	return entry, nil
}
