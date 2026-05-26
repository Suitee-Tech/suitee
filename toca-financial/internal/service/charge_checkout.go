package service

import (
	"context"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/abacate"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
)

// chargeCheckoutLookup is the optional repository capability used to resolve a
// charge from an Abacate Pay checkout id. The Postgres repo implements it; test
// mocks of charge.RepositoryInterface need not.
type chargeCheckoutLookup interface {
	GetByAbacateCheckoutID(ctx context.Context, checkoutID string) (*charge.Charge, error)
}

// issueChargeCheckout creates an Abacate Pay v2 checkout for a charge: it
// resolves the real payer (lead) via the CRM client and creates the checkout,
// mutating the charge with the resulting ids/URL. When c.AbacateProductID is
// already set — a shared product, e.g. for recurring monthly rent — it is
// reused; otherwise an ephemeral product priced at the charge total is created.
//
// Best-effort: when the gateway or CRM client is unavailable it records the
// reason on charge.PaymentError and returns an error the caller may ignore so
// the charge still persists for a later retry.
func issueChargeCheckout(ctx context.Context, gateway AbacatePayGateway, crm chargePartyLookup, c *charge.Charge) error {
	if gateway == nil {
		return nil // gateway not configured (tests / degraded dev) — skip silently
	}

	customer, err := resolveChargeCustomer(ctx, crm, c)
	if err != nil {
		c.PaymentError = err.Error()
		slog.Warn("charge checkout skipped: cannot resolve payer", "charge_id", c.ID, "error", err)
		return err
	}

	externalID := fmt.Sprintf("charge-%s-rev%d", c.ID, c.CheckoutRevision)

	productID := c.AbacateProductID
	if productID == "" {
		product, err := gateway.CreateProduct(ctx, abacate.ProductInput{
			ExternalID: externalID,
			Name:       chargeProductName(c),
			PriceCents: c.TotalAmount.Cents(),
			Currency:   "BRL",
		})
		if err != nil {
			c.PaymentError = err.Error()
			slog.Error("failed to create Abacate product for charge", "charge_id", c.ID, "error", err)
			return err
		}
		productID = product.ID
	}

	checkout, err := gateway.CreateCheckout(ctx, abacate.CheckoutInput{
		ProductID:  productID,
		Quantity:   1,
		Method:     chargeCheckoutMethod(c.PaymentMethods),
		ExternalID: externalID,
		Customer:   customer,
		Metadata: map[string]any{
			"tenant_id":   c.TenantID,
			"charge_id":   c.ID,
			"contract_id": c.ContractID,
		},
	})
	if err != nil {
		c.PaymentError = err.Error()
		slog.Error("failed to create Abacate checkout for charge", "charge_id", c.ID, "error", err)
		return err
	}

	c.AbacateProductID = productID
	c.AbacateCheckoutID = checkout.ID
	c.PaymentID = checkout.ID
	c.PaymentURL = checkout.URL
	c.PaymentError = ""
	return nil
}

// issueCheckoutForCharge issues a v2 checkout for a charge using the service's
// own gateway + CRM client.
func (s *ChargeService) issueCheckoutForCharge(ctx context.Context, c *charge.Charge) error {
	return issueChargeCheckout(ctx, s.gateway, s.crmClient, c)
}

// ReissueCheckout discards the charge's current checkout and issues a fresh one
// — used when an unpaid charge's amount or due date changes. Abacate Pay v2 has
// no checkout-cancel endpoint, so the old checkout is left to expire; its id is
// kept in PriorCheckoutIDs so a late payment on the old link still reconciles.
func (s *ChargeService) ReissueCheckout(ctx context.Context, tenantID, chargeID string) (*charge.Charge, error) {
	c, err := s.repo.GetByID(ctx, tenantID, chargeID)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, charge.ErrNotFound
	}
	if c.Status == charge.StatusPaid || c.Status == charge.StatusPartiallyPaid {
		return nil, fmt.Errorf("cannot reissue checkout for a %s charge: %w", strings.ToLower(string(c.Status)), charge.ErrInvalidState)
	}
	if s.gateway == nil {
		return c, nil // gateway not configured — nothing to reissue
	}

	if c.AbacateCheckoutID != "" {
		c.PriorCheckoutIDs = append(c.PriorCheckoutIDs, c.AbacateCheckoutID)
	}
	c.CheckoutRevision++
	c.AbacateCheckoutID = ""
	c.AbacateProductID = ""
	c.PaymentID = ""
	c.PaymentURL = ""

	issueErr := s.issueCheckoutForCharge(ctx, c)
	// Persist either outcome: a success carries the new checkout, a failure
	// carries the cleared state + PaymentError for the UI.
	if err := s.repo.Update(ctx, c); err != nil {
		return nil, err
	}
	if issueErr != nil {
		return nil, issueErr
	}
	return c, nil
}

// MarkPaidByCheckoutID flips the charge behind an Abacate Pay checkout to PAID,
// driven by a billing.paid webhook. The bool reports whether a charge matched
// the checkout id (false means the id belongs to a standalone payment, not a
// charge). Idempotent: a peer that already settled — concurrent webhook
// retry, reconcile poller, manual UI action — short-circuits inside
// MarkPaidByGateway's lock-guarded read.
//
// Stamps last_reconciled_at on the matched charge regardless of whether the
// status changed. That's the webhook half of cross-path idempotency with
// ChargeReconciliationService — the next reconcile tick within sinceMinutes
// will see the timestamp and skip the row instead of re-polling. See
// migration 20260527120200 for the column + index.
func (s *ChargeService) MarkPaidByCheckoutID(ctx context.Context, checkoutID, method string) (bool, error) {
	lookup, ok := s.repo.(chargeCheckoutLookup)
	if !ok {
		return false, nil
	}
	c, err := lookup.GetByAbacateCheckoutID(ctx, checkoutID)
	if err != nil {
		return false, err
	}
	if c == nil {
		return false, nil
	}
	if method == "" {
		method = "ABACATEPAY"
	}
	// MarkPaidByGateway is the safe entry point for gateway-driven flows: it
	// uses SELECT ... FOR UPDATE so a peer pod (reconcile poller or another
	// webhook delivery) racing on the same row observes the settled state and
	// returns without re-emitting audit / running rental-config side effects.
	// externalRef = the Abacate checkout id so the audit trail and CNAB
	// remessa can trace which PSP record actually settled the charge.
	if _, err := s.MarkPaidByGateway(ctx, c.TenantID, c.ID, method, checkoutID, time.Now(), c.TotalAmount.Float()); err != nil {
		return true, err
	}
	if touchErr := s.repo.TouchReconciledAt(ctx, c.TenantID, c.ID); touchErr != nil {
		slog.Warn("charge: touch reconciled_at failed after mark paid", "charge_id", c.ID, "error", touchErr)
	}
	return true, nil
}

// resolveChargeCustomer loads the charge's payer lead from the CRM service and
// maps it to Abacate customer data. The payer is the tenant party
// (locatário/comprador) carried on the charge.
func resolveChargeCustomer(ctx context.Context, crm chargePartyLookup, c *charge.Charge) (*abacate.CustomerInfo, error) {
	if crm == nil {
		return nil, fmt.Errorf("crm client not configured")
	}
	if c.TenantPartyID == "" {
		return nil, fmt.Errorf("charge has no tenant_party_id")
	}
	lead, err := crm.GetLead(ctx, c.TenantID, c.TenantPartyID)
	if err != nil {
		return nil, fmt.Errorf("failed to load payer lead %s: %w", c.TenantPartyID, err)
	}
	if lead == nil {
		return nil, fmt.Errorf("payer lead %s not found", c.TenantPartyID)
	}
	if strings.TrimSpace(lead.Email) == "" || strings.TrimSpace(lead.Documentation) == "" {
		return nil, fmt.Errorf("payer lead %s is missing email or document", c.TenantPartyID)
	}
	return &abacate.CustomerInfo{
		Name:      lead.Name,
		Email:     lead.Email,
		TaxID:     lead.Documentation,
		Cellphone: lead.Phone,
	}, nil
}

// chargeCheckoutMethod maps a charge's allowed payment methods to a single
// Abacate Pay v2 checkout method. The v2 SDK accepts one method; an empty
// result lets Abacate Pay offer every supported method (PIX + CARD).
func chargeCheckoutMethod(methods []string) abacate.CheckoutMethod {
	if len(methods) != 1 {
		return ""
	}
	switch strings.ToUpper(strings.TrimSpace(methods[0])) {
	case "PIX":
		return abacate.MethodPix
	case "CARD", "CREDIT_CARD":
		return abacate.MethodCard
	default:
		return ""
	}
}

// chargeProductName derives a safe Abacate product name from the charge,
// trimmed to 60 runes.
func chargeProductName(c *charge.Charge) string {
	name := strings.TrimSpace(c.Description)
	if name == "" {
		name = "Cobrança " + string(c.Type)
	}
	if r := []rune(name); len(r) > 60 {
		return string(r[:60])
	}
	return name
}
