package handlers

import (
	"time"

	"github.com/oginoino/toca/pkg/domain/valueobjects"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/transfer"
	"github.com/oginoino/toca/toca-financial/internal/providers"
	service "github.com/oginoino/toca/toca-financial/internal/services"
)

// PortalChargeLineItemDTO expõe apenas a composição visível ao cliente, sem
// identificadores econômicos internos (economic_owner_id, rule_version_id,
// allocation_type, settlement_mode).
type PortalChargeLineItemDTO struct {
	ID          string `json:"id"`
	Description string `json:"description"`
	AmountCents int64  `json:"amount_cents"`
	SourceType  string `json:"source_type,omitempty"`
}

// PortalChargeDTO é a allowlist serializada por /client-portal/charges*.
// Remove payments.allocations, reminders_sent, applied_event_ids,
// source_event_id, payment_external_id e payment_provider.
type PortalChargeDTO struct {
	ID                     string                    `json:"id"`
	TenantID               string                    `json:"tenant_id"`
	ContractID             string                    `json:"contract_id"`
	DealID                 string                    `json:"deal_id,omitempty"`
	PropertyID             string                    `json:"property_id"`
	LeadID                 string                    `json:"lead_id,omitempty"`
	OwnerID                string                    `json:"owner_id,omitempty"`
	Type                   charge.ChargeType         `json:"type"`
	Description            string                    `json:"description"`
	ReferenceMonth         string                    `json:"reference_month"`
	Amount                 valueobjects.Money        `json:"amount"`
	LateFee                valueobjects.Money        `json:"late_fee"`
	Interest               valueobjects.Money        `json:"interest"`
	Discount               valueobjects.Money        `json:"discount"`
	TotalAmount            valueobjects.Money        `json:"total_amount"`
	DueDate                time.Time                 `json:"due_date"`
	PaidAt                 *time.Time                `json:"paid_at,omitempty"`
	PaidAmount             *valueobjects.Money       `json:"paid_amount,omitempty"`
	RemainingAmountCents   int64                     `json:"remaining_amount_cents"`
	PaymentMethod          string                    `json:"payment_method,omitempty"`
	// Safe payment provenance exposed to the client portal. Internal proof_url,
	// operator notes, recorded_by, and gateway fees remain strictly excluded.
	PaymentSource          string                    `json:"payment_source,omitempty"`
	PaymentProvider        string                    `json:"payment_provider,omitempty"`
	PSPReceiptURL          string                    `json:"psp_receipt_url,omitempty"`
	PaymentURL             string                    `json:"payment_url,omitempty"`
	PaymentExpiresAt       *time.Time                `json:"payment_expires_at,omitempty"`
	StalePaymentLink       bool                      `json:"stale_payment_link"`
	PaymentLinkState       string                    `json:"payment_link_state,omitempty"`
	EnabledMethods         []string                  `json:"enabled_methods,omitempty"`
	AgencyName             string                    `json:"agency_name,omitempty"`
	LinkReissueRequestedAt *time.Time                `json:"link_reissue_requested_at,omitempty"`
	Status                 charge.Status             `json:"status"`
	LineItems              []PortalChargeLineItemDTO `json:"line_items,omitempty"`
	CreatedAt              time.Time                 `json:"created_at"`
	UpdatedAt              time.Time                 `json:"updated_at"`
}

func portalRemainingCents(ch *charge.Charge) int64 {
	if ch == nil {
		return 0
	}
	switch ch.Status {
	case charge.StatusCancelled, charge.StatusReversed, charge.StatusPaid:
		return 0
	}
	total := ch.TotalAmount.Cents()
	if total <= 0 {
		total = ch.Amount.Cents()
	}
	paid := int64(0)
	if ch.PaidAmount != nil {
		paid = ch.PaidAmount.Cents()
	}
	rem := total - paid
	if rem < 0 {
		return 0
	}
	return rem
}

func portalIsLinkExpired(ch *charge.Charge, now time.Time) bool {
	if ch == nil || ch.PaymentExpiresAt == nil || ch.PaymentExpiresAt.IsZero() {
		return false
	}
	return ch.PaymentExpiresAt.Before(now)
}

func portalSanitizedPaymentLinkState(ch *charge.Charge, now time.Time) string {
	if ch == nil || ch.IsSandbox {
		return ""
	}
	switch ch.Status {
	case charge.StatusPaid, charge.StatusCancelled, charge.StatusReversed:
		return ""
	}
	if ch.StalePaymentLink || ch.PaymentLinkState == "stale" ||
		ch.PaymentLinkState == "generating" || ch.PaymentLinkState == "cancelling" || ch.PaymentLinkState == "cancel_failed" {
		return "updating"
	}
	if ch.PaymentURL != "" && portalIsLinkExpired(ch, now) {
		return "expired"
	}
	if ch.PaymentURL != "" {
		return "active"
	}
	return ""
}

// portalSanitizedPaymentURL hides stale, expired, sandbox, or closed-charge
// checkout URLs server-side so stale links never reach the client browser.
func portalSanitizedPaymentURL(ch *charge.Charge, now time.Time) string {
	if ch == nil || ch.IsSandbox || ch.PaymentURL == "" {
		return ""
	}
	switch ch.Status {
	case charge.StatusPaid, charge.StatusCancelled, charge.StatusReversed:
		return ""
	}
	if ch.StalePaymentLink {
		return ""
	}
	switch ch.PaymentLinkState {
	case "stale", "generating", "cancelling", "cancel_failed":
		return ""
	}
	if portalIsLinkExpired(ch, now) {
		return ""
	}
	return ch.PaymentURL
}

func toPortalChargeDTO(ch *charge.Charge) *PortalChargeDTO {
	if ch == nil {
		return nil
	}
	now := time.Now().UTC()
	dto := &PortalChargeDTO{
		ID:                     ch.ID,
		TenantID:               ch.TenantID,
		ContractID:             ch.ContractID,
		DealID:                 ch.DealID,
		PropertyID:             ch.PropertyID,
		LeadID:                 ch.LeadID,
		OwnerID:                ch.OwnerID,
		Type:                   ch.Type,
		Description:            ch.Description,
		ReferenceMonth:         ch.ReferenceMonth,
		Amount:                 ch.Amount,
		LateFee:                ch.LateFee,
		Interest:               ch.Interest,
		Discount:               ch.Discount,
		TotalAmount:            ch.TotalAmount,
		DueDate:                ch.DueDate,
		PaidAt:                 ch.PaidAt,
		PaidAmount:             ch.PaidAmount,
		RemainingAmountCents:   portalRemainingCents(ch),
		PaymentMethod:          ch.PaymentMethod,
		PaymentSource:          portalPaymentSource(ch),
		PaymentProvider:        portalPaymentProviderLabel(ch),
		PSPReceiptURL:          portalPSPReceiptURL(ch),
		PaymentURL:             portalSanitizedPaymentURL(ch, now),
		PaymentExpiresAt:       ch.PaymentExpiresAt,
		StalePaymentLink:       ch.StalePaymentLink || ch.PaymentLinkState == "stale",
		PaymentLinkState:       portalSanitizedPaymentLinkState(ch, now),
		LinkReissueRequestedAt: ch.LinkReissueRequestedAt,
		Status:                 ch.Status,
		CreatedAt:              ch.CreatedAt,
		UpdatedAt:              ch.UpdatedAt,
	}
	if len(ch.LineItems) > 0 {
		dto.LineItems = make([]PortalChargeLineItemDTO, 0, len(ch.LineItems))
		var hiddenAdminCents int64
		rentalBaseIdx := -1
		for _, item := range ch.LineItems {
			// Oculta a linha interna de taxa de administração e recompõe no valor
			// bruto do aluguel para que Σ line_items feche com dto.Amount.
			if item.SourceType == "rental_bundled_item" && item.SourceID == "admin_fee" {
				hiddenAdminCents += item.AmountCents
				continue
			}
			if item.SourceType == "rental_base" {
				rentalBaseIdx = len(dto.LineItems)
			}
			dto.LineItems = append(dto.LineItems, PortalChargeLineItemDTO{
				ID:          item.ID,
				Description: item.Description,
				AmountCents: item.AmountCents,
				SourceType:  item.SourceType,
			})
		}
		if hiddenAdminCents > 0 && rentalBaseIdx >= 0 {
			dto.LineItems[rentalBaseIdx].AmountCents += hiddenAdminCents
			dto.LineItems[rentalBaseIdx].Description = "Aluguel"
		}
	}
	return dto
}

func portalPaymentSource(ch *charge.Charge) string {
	if ch == nil || len(ch.Payments) == 0 {
		return ""
	}
	for i := len(ch.Payments) - 1; i >= 0; i-- {
		if ch.Payments[i].Source != "" {
			return ch.Payments[i].Source
		}
	}
	return ""
}

func portalPaymentProviderLabel(ch *charge.Charge) string {
	if ch == nil || ch.IsSandbox {
		return ""
	}
	raw := ""
	for i := len(ch.Payments) - 1; i >= 0; i-- {
		if ch.Payments[i].Source == "gateway" && ch.Payments[i].Provider != "" {
			raw = ch.Payments[i].Provider
			break
		}
	}
	if raw == "" {
		return ""
	}
	return friendlyGatewayProviderName(raw)
}

func friendlyGatewayProviderName(raw string) string {
	switch raw {
	case "asaas":
		return "Asaas"
	case "stripe":
		return "Stripe"
	case "mercadopago":
		return "Mercado Pago"
	case "pagarme":
		return "Pagar.me"
	case "abacatepay":
		return "AbacatePay"
	default:
		return ""
	}
}

func portalPSPReceiptURL(ch *charge.Charge) string {
	if ch == nil || ch.IsSandbox {
		return ""
	}
	for i := len(ch.Payments) - 1; i >= 0; i-- {
		if u := providers.SafeHTTPSReceiptURL(ch.Payments[i].PSPReceiptURL); u != "" {
			return u
		}
	}
	return ""
}

func toPortalChargeDTOs(items []*charge.Charge) []*PortalChargeDTO {
	out := make([]*PortalChargeDTO, 0, len(items))
	for _, item := range items {
		if dto := toPortalChargeDTO(item); dto != nil {
			out = append(out, dto)
		}
	}
	return out
}

// PortalEconomicBreakdownDTO preserva apenas os campos usados pelo portal do
// proprietário (PortalRepassesView), ocultando receita interna, comissões a
// pagar, parceiros e valor retido da agência.
type PortalEconomicBreakdownDTO struct {
	Flow                       string `json:"flow"`
	GrossCents                 int64  `json:"gross_cents"`
	OwnerPayableCents          int64  `json:"owner_payable_cents"`
	AdminFeeCents              int64  `json:"admin_fee_cents,omitempty"`
	IntermediationRevenueCents int64  `json:"intermediation_revenue_cents,omitempty"`
	CommissionFundedCents      int64  `json:"commission_funded_cents,omitempty"`
}

// PortalTransferDTO é a allowlist serializada por /client-portal/transfers*.
// Remove proof_url, approved_by, processed_by, history interno,
// delinquency_case_id, delinquency_hold_reason, settlement_journal_source_id e
// owner_balance_movements.
type PortalTransferDTO struct {
	ID                    string                      `json:"id"`
	TenantID              string                      `json:"tenant_id"`
	ContractID            string                      `json:"contract_id"`
	OwnerID               string                      `json:"owner_id"`
	PropertyID            string                      `json:"property_id"`
	PropertyTitle         string                      `json:"property_title,omitempty"`
	AgencyName            string                      `json:"agency_name,omitempty"`
	ReferenceMonth        string                      `json:"reference_month"`
	SettlementType        string                      `json:"settlement_type,omitempty"`
	GrossRent             float64                     `json:"gross_rent"`
	AdminFeePercent       float64                     `json:"admin_fee_percent"`
	AdminFeeAmount        float64                     `json:"admin_fee_amount"`
	MaintenanceDeductions float64                     `json:"maintenance_deductions"`
	OtherDeductions       float64                     `json:"other_deductions"`
	DeductionDetails      []transfer.Deduction        `json:"deduction_details,omitempty"`
	NetAmount             float64                     `json:"net_amount"`
	OwnerBalance          *transfer.OwnerBalance      `json:"owner_balance,omitempty"`
	DelinquencyHeldCents  int64                       `json:"delinquency_held_cents,omitempty"`
	EconomicBreakdown     *PortalEconomicBreakdownDTO `json:"economic_breakdown,omitempty"`
	Status                transfer.Status             `json:"status"`
	ProcessedAt           *time.Time                  `json:"processed_at,omitempty"`
	ApprovedAt            *time.Time                  `json:"approved_at,omitempty"`
	BankAccount           string                      `json:"bank_account,omitempty"`
	Notes                 string                      `json:"notes,omitempty"`
	CreatedAt             time.Time                   `json:"created_at"`
	UpdatedAt             time.Time                   `json:"updated_at"`
}

func toPortalTransferDTO(t *transfer.OwnerTransfer) *PortalTransferDTO {
	if t == nil {
		return nil
	}
	dto := &PortalTransferDTO{
		ID:                    t.ID,
		TenantID:              t.TenantID,
		ContractID:            t.ContractID,
		OwnerID:               t.OwnerID,
		PropertyID:            t.PropertyID,
		ReferenceMonth:        t.ReferenceMonth,
		SettlementType:        t.SettlementType,
		GrossRent:             t.GrossRent,
		AdminFeePercent:       t.AdminFeePercent,
		AdminFeeAmount:        t.AdminFeeAmount,
		MaintenanceDeductions: t.MaintenanceDeductions,
		OtherDeductions:       t.OtherDeductions,
		DeductionDetails:      t.DeductionDetails,
		NetAmount:             t.NetAmount,
		OwnerBalance:          t.OwnerBalance,
		DelinquencyHeldCents:  t.DelinquencyHeldCents,
		Status:                t.Status,
		ProcessedAt:           t.ProcessedAt,
		ApprovedAt:            t.ApprovedAt,
		BankAccount:           t.BankAccount,
		Notes:                 t.Notes,
		CreatedAt:             t.CreatedAt,
		UpdatedAt:             t.UpdatedAt,
	}
	if t.EconomicBreakdown != nil {
		dto.EconomicBreakdown = &PortalEconomicBreakdownDTO{
			Flow:                       t.EconomicBreakdown.Flow,
			GrossCents:                 t.EconomicBreakdown.GrossCents,
			OwnerPayableCents:          t.EconomicBreakdown.OwnerPayableCents,
			AdminFeeCents:              t.EconomicBreakdown.AdminFeeCents,
			IntermediationRevenueCents: t.EconomicBreakdown.IntermediationRevenueCents,
			CommissionFundedCents:      t.EconomicBreakdown.CommissionFundedCents,
		}
	}
	return dto
}

func toPortalTransferDTOs(items []*transfer.OwnerTransfer) []*PortalTransferDTO {
	out := make([]*PortalTransferDTO, 0, len(items))
	for _, item := range items {
		if dto := toPortalTransferDTO(item); dto != nil {
			out = append(out, dto)
		}
	}
	return out
}

// PortalStatementTransferDTO remove campos internos de OwnerTransfer dentro do
// demonstrativo mensal exibido no portal.
type PortalStatementTransferDTO struct {
	*PortalTransferDTO
	StatementFlow                        string   `json:"statement_flow"`
	BrokerageAmount                      *float64 `json:"brokerage_amount"`
	IntermediationAmount                 *float64 `json:"intermediation_amount"`
	IntermediationCommissionFundedAmount *float64 `json:"intermediation_commission_funded_amount"`
	IntermediationOutstandingAmount      *float64 `json:"intermediation_outstanding_amount"`
}

// PortalMonthlyStatementDTO omite `journal_totals` (contas contábeis internas
// da imobiliária sem recorte de competência) e sanitiza cada repasse.
type PortalMonthlyStatementDTO struct {
	TenantID                             string                        `json:"tenant_id"`
	OwnerLeadID                          string                        `json:"owner_lead_id"`
	Year                                 int                           `json:"year"`
	Month                                int                           `json:"month"`
	ReferenceMonth                       string                        `json:"reference_month"`
	GrossRent                            float64                       `json:"gross_rent"`
	AdminFeeAmount                       float64                       `json:"admin_fee_amount"`
	MaintenanceDeductions                float64                       `json:"maintenance_deductions"`
	OtherDeductions                      float64                       `json:"other_deductions"`
	NetAmount                            float64                       `json:"net_amount"`
	IntermediationAmount                 float64                       `json:"intermediation_amount"`
	IntermediationCommissionFundedAmount float64                       `json:"intermediation_commission_funded_amount"`
	IntermediationOutstandingAmount      float64                       `json:"intermediation_outstanding_amount"`
	OwnerBalanceTotal                    float64                       `json:"owner_balance_total"`
	ReservedAmount                       float64                       `json:"reserved_amount"`
	BlockedAmount                        float64                       `json:"blocked_amount"`
	AvailableAmount                      float64                       `json:"available_amount"`
	BalanceCoveredCount                  int                           `json:"balance_covered_count"`
	ManagedBills                         []service.ManagedBillLine     `json:"managed_bills"`
	ManagedBillsTotal                    float64                       `json:"managed_bills_total"`
	FlowSummaries                        []service.StatementFlowSummary `json:"flow_summaries"`
	Transfers                            []*PortalStatementTransferDTO `json:"transfers"`
}

func toPortalMonthlyStatementDTO(stmt *service.MonthlyStatement) *PortalMonthlyStatementDTO {
	if stmt == nil {
		return nil
	}
	transfers := make([]*PortalStatementTransferDTO, 0, len(stmt.Transfers))
	for _, st := range stmt.Transfers {
		if st == nil {
			continue
		}
		transfers = append(transfers, &PortalStatementTransferDTO{
			PortalTransferDTO:                    toPortalTransferDTO(st.OwnerTransfer),
			StatementFlow:                        st.StatementFlow,
			BrokerageAmount:                      st.BrokerageAmount,
			IntermediationAmount:                 st.IntermediationAmount,
			IntermediationCommissionFundedAmount: st.IntermediationCommissionFundedAmount,
			IntermediationOutstandingAmount:      st.IntermediationOutstandingAmount,
		})
	}
	return &PortalMonthlyStatementDTO{
		TenantID:                             stmt.TenantID,
		OwnerLeadID:                          stmt.OwnerLeadID,
		Year:                                 stmt.Year,
		Month:                                stmt.Month,
		ReferenceMonth:                       stmt.ReferenceMonth,
		GrossRent:                            stmt.GrossRent,
		AdminFeeAmount:                       stmt.AdminFeeAmount,
		MaintenanceDeductions:                stmt.MaintenanceDeductions,
		OtherDeductions:                      stmt.OtherDeductions,
		NetAmount:                            stmt.NetAmount,
		IntermediationAmount:                 stmt.IntermediationAmount,
		IntermediationCommissionFundedAmount: stmt.IntermediationCommissionFundedAmount,
		IntermediationOutstandingAmount:      stmt.IntermediationOutstandingAmount,
		OwnerBalanceTotal:                    stmt.OwnerBalanceTotal,
		ReservedAmount:                       stmt.ReservedAmount,
		BlockedAmount:                        stmt.BlockedAmount,
		AvailableAmount:                      stmt.AvailableAmount,
		BalanceCoveredCount:                  stmt.BalanceCoveredCount,
		ManagedBills:                         stmt.ManagedBills,
		ManagedBillsTotal:                    stmt.ManagedBillsTotal,
		FlowSummaries:                        stmt.FlowSummaries,
		Transfers:                            transfers,
	}
}
