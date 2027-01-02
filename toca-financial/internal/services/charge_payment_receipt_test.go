package services

import (
	"context"
	"errors"
	"net/http"
	"testing"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/providers"
)

type stubReceiptGateway struct {
	receiptURL string
	err        error
	lastExtID  string
}

func (s *stubReceiptGateway) ProviderName() string { return "asaas" }
func (s *stubReceiptGateway) CreatePaymentLink(context.Context, providers.PaymentLinkInput) (*providers.PaymentLink, error) {
	return nil, errors.New("unused")
}
func (s *stubReceiptGateway) VerifyWebhookSignature(http.Header, []byte) error { return nil }
func (s *stubReceiptGateway) ParseWebhookEvent([]byte) (*providers.GatewayWebhookEvent, error) {
	return nil, errors.New("unused")
}
func (s *stubReceiptGateway) FetchPaymentReceipt(_ context.Context, externalID string) (string, error) {
	s.lastExtID = externalID
	return s.receiptURL, s.err
}

type stubGatewaySource struct {
	resolved *providers.ResolvedGateway
	err      error
}

func (s *stubGatewaySource) LoadDefault(context.Context, string, string) (*providers.ResolvedGateway, error) {
	return s.resolved, s.err
}
func (s *stubGatewaySource) LoadByID(context.Context, string, string) (*providers.ResolvedGateway, error) {
	return s.resolved, s.err
}
func (s *stubGatewaySource) LoadByWebhookKeyHash(context.Context, string) (*providers.ResolvedGateway, error) {
	return s.resolved, s.err
}

func TestMarkPaidManualIdempotent_PersistsEvidence(t *testing.T) {
	repo := &optimisticChargeRepo{
		mockChargeRepo: &mockChargeRepo{},
		stored:         newCASPaymentCharge(t),
	}
	svc := NewChargeService(repo, nil)

	paidAt := time.Date(2026, time.August, 10, 14, 0, 0, 0, time.UTC)
	got, err := svc.MarkPaidManualIdempotent(
		context.Background(),
		repo.stored.TenantID,
		repo.stored.ID,
		"PIX",
		40,
		"pmt-manual-1",
		paidAt,
		&ManualPaymentEvidence{
			ProofURL:   "https://example.com/comprovante.pdf",
			Note:       "Conferido no extrato bancario",
			RecordedBy: "user-admin-1",
		},
	)
	if err != nil {
		t.Fatalf("MarkPaidManualIdempotent: %v", err)
	}
	if len(got.Payments) != 1 {
		t.Fatalf("expected 1 payment, got %d", len(got.Payments))
	}
	p := got.Payments[0]
	if p.Source != "manual" || p.ProofURL != "https://example.com/comprovante.pdf" || p.Note != "Conferido no extrato bancario" || p.RecordedBy != "user-admin-1" {
		t.Fatalf("unexpected payment evidence: %+v", p)
	}
}

func TestRefreshPaymentReceipt_SuccessAndSafety(t *testing.T) {
	t.Run("fetches and persists HTTPS receipt URL", func(t *testing.T) {
		c := newCASPaymentCharge(t)
		c.GatewayConfigID = "cfg-asaas-1"
		c.PSPChargeID = "pay_asaas_42"
		paidAt := time.Date(2026, time.August, 10, 14, 0, 0, 0, time.UTC)
		if _, err := c.ApplyPayment("pmt-gw-1", 40, "PIX", paidAt); err != nil {
			t.Fatalf("ApplyPayment: %v", err)
		}
		c.Payments[0].Source = "gateway"
		c.Payments[0].ExternalID = "pay_asaas_42"

		repo := &optimisticChargeRepo{mockChargeRepo: &mockChargeRepo{}, stored: c}
		gw := &stubReceiptGateway{receiptURL: "https://asaas.com/comprovantes/pay_asaas_42"}
		svc := NewChargeService(repo, nil)
		svc.WithGatewayResolver(providers.NewGatewayResolver(&stubGatewaySource{
			resolved: &providers.ResolvedGateway{
				ConfigID: "cfg-asaas-1",
				TenantID: c.TenantID,
				Provider: "asaas",
				Gateway:  gw,
			},
		}, providers.ResolverOptions{}))

		got, err := svc.RefreshPaymentReceipt(context.Background(), c.TenantID, c.ID, "pmt-gw-1")
		if err != nil {
			t.Fatalf("RefreshPaymentReceipt: %v", err)
		}
		if gw.lastExtID != "pay_asaas_42" {
			t.Fatalf("lastExtID = %q, want pay_asaas_42", gw.lastExtID)
		}
		if got.Payments[0].PSPReceiptURL != "https://asaas.com/comprovantes/pay_asaas_42" {
			t.Fatalf("PSPReceiptURL = %q", got.Payments[0].PSPReceiptURL)
		}
		if got.Payments[0].Provider != "asaas" {
			t.Fatalf("Provider = %q, want asaas", got.Payments[0].Provider)
		}
	})

	t.Run("rejects insecure HTTP URL from provider", func(t *testing.T) {
		c := newCASPaymentCharge(t)
		c.GatewayConfigID = "cfg-asaas-1"
		paidAt := time.Date(2026, time.August, 10, 14, 0, 0, 0, time.UTC)
		if _, err := c.ApplyPayment("pmt-gw-2", 40, "PIX", paidAt); err != nil {
			t.Fatalf("ApplyPayment: %v", err)
		}
		c.Payments[0].Source = "gateway"
		c.Payments[0].ExternalID = "pay_asaas_99"

		repo := &optimisticChargeRepo{mockChargeRepo: &mockChargeRepo{}, stored: c}
		gw := &stubReceiptGateway{receiptURL: "http://insecure.example/receipt"}
		svc := NewChargeService(repo, nil)
		svc.WithGatewayResolver(providers.NewGatewayResolver(&stubGatewaySource{
			resolved: &providers.ResolvedGateway{
				ConfigID: "cfg-asaas-1",
				TenantID: c.TenantID,
				Provider: "asaas",
				Gateway:  gw,
			},
		}, providers.ResolverOptions{}))

		_, err := svc.RefreshPaymentReceipt(context.Background(), c.TenantID, c.ID, "pmt-gw-2")
		if !errors.Is(err, ErrReceiptNotAvailable) {
			t.Fatalf("expected ErrReceiptNotAvailable, got %v", err)
		}
	})

	t.Run("rejects sandbox charge", func(t *testing.T) {
		c := newCASPaymentCharge(t)
		c.IsSandbox = true
		repo := &optimisticChargeRepo{mockChargeRepo: &mockChargeRepo{}, stored: c}
		svc := NewChargeService(repo, nil)
		svc.WithGatewayResolver(providers.NewGatewayResolver(&stubGatewaySource{}, providers.ResolverOptions{}))

		_, err := svc.RefreshPaymentReceipt(context.Background(), c.TenantID, c.ID, "")
		if !errors.Is(err, ErrReceiptLookupNotSupported) {
			t.Fatalf("expected ErrReceiptLookupNotSupported, got %v", err)
		}
	})
}
