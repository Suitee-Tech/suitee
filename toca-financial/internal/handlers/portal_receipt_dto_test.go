package handlers

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/oginoino/toca/pkg/domain/valueobjects"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
)

func TestToPortalChargeDTO_PaymentProvenancePrivacy(t *testing.T) {
	now := time.Now().UTC()
	t.Run("production gateway exposes friendly provider and HTTPS receipt only", func(t *testing.T) {
		ch := &charge.Charge{
			ID:              "chg-prod-1",
			TenantID:        "tenant-1",
			Status:          charge.StatusPaid,
			Amount:          valueobjects.NewMoney(320000),
			TotalAmount:     valueobjects.NewMoney(320000),
			PaidAmount:      ptrMoney(320000),
			PaymentProvider: "asaas",
			GatewayFeeCents: 199,
			DueDate:         now,
			Payments: []charge.PaymentEntry{
				{
					ID:              "pmt-1",
					AmountCents:     320000,
					Method:          "PIX",
					PaidAt:          now,
					Source:          "gateway",
					Provider:        "asaas",
					ExternalID:      "pay_secret_ext_1",
					ExternalEventID: "evt_secret_1",
					GatewayFeeCents: 199,
					PSPReceiptURL:   "https://asaas.com/comprovantes/pay_1",
					ProofURL:        "https://internal-bucket/secret-proof.pdf",
					Note:            "internal operator note",
					RecordedBy:      "admin-uuid-secret",
				},
			},
		}

		dto := toPortalChargeDTO(ch)
		if dto.PaymentSource != "gateway" {
			t.Fatalf("PaymentSource = %q, want gateway", dto.PaymentSource)
		}
		if dto.PaymentProvider != "Asaas" {
			t.Fatalf("PaymentProvider = %q, want Asaas", dto.PaymentProvider)
		}
		if dto.PSPReceiptURL != "https://asaas.com/comprovantes/pay_1" {
			t.Fatalf("PSPReceiptURL = %q", dto.PSPReceiptURL)
		}

		raw, err := json.Marshal(dto)
		if err != nil {
			t.Fatalf("marshal: %v", err)
		}
		text := string(raw)
		for _, forbidden := range []string{
			"proof_url",
			"secret-proof",
			"internal operator note",
			"recorded_by",
			"admin-uuid-secret",
			"external_id",
			"pay_secret_ext_1",
			"external_event_id",
			"evt_secret_1",
			"gateway_fee_cents",
		} {
			if strings.Contains(text, forbidden) {
				t.Fatalf("portal DTO leaked forbidden token %q: %s", forbidden, text)
			}
		}
	})

	t.Run("sandbox omits provider and receipt url", func(t *testing.T) {
		ch := &charge.Charge{
			ID:        "chg-sbx-1",
			TenantID:  "tenant-1",
			IsSandbox: true,
			Status:    charge.StatusPaid,
			Amount:    valueobjects.NewMoney(10000),
			DueDate:   now,
			Payments: []charge.PaymentEntry{
				{
					ID:            "pmt-sbx-1",
					AmountCents:   10000,
					Method:        "PIX",
					PaidAt:        now,
					Source:        "gateway",
					Provider:      "sandbox",
					PSPReceiptURL: "https://sandbox.example/receipt",
				},
			},
		}
		dto := toPortalChargeDTO(ch)
		if dto.PaymentProvider != "" {
			t.Fatalf("sandbox PaymentProvider must be empty, got %q", dto.PaymentProvider)
		}
		if dto.PSPReceiptURL != "" {
			t.Fatalf("sandbox PSPReceiptURL must be empty, got %q", dto.PSPReceiptURL)
		}
	})

	t.Run("non-https psp receipt url is dropped", func(t *testing.T) {
		ch := &charge.Charge{
			ID:       "chg-http-1",
			TenantID: "tenant-1",
			Status:   charge.StatusPaid,
			Amount:   valueobjects.NewMoney(10000),
			DueDate:  now,
			Payments: []charge.PaymentEntry{
				{
					ID:            "pmt-http-1",
					AmountCents:   10000,
					Method:        "PIX",
					PaidAt:        now,
					Source:        "gateway",
					Provider:      "stripe",
					PSPReceiptURL: "http://insecure.example/receipt",
				},
			},
		}
		dto := toPortalChargeDTO(ch)
		if dto.PSPReceiptURL != "" {
			t.Fatalf("expected insecure receipt URL to be dropped, got %q", dto.PSPReceiptURL)
		}
	})

	t.Run("terminal statuses report zero remaining balance", func(t *testing.T) {
		for _, status := range []charge.Status{charge.StatusCancelled, charge.StatusReversed, charge.StatusPaid} {
			ch := &charge.Charge{
				ID:          "chg-" + string(status),
				TenantID:    "tenant-1",
				Status:      status,
				Amount:      valueobjects.NewMoney(250000),
				TotalAmount: valueobjects.NewMoney(250000),
			}
			if got := portalRemainingCents(ch); got != 0 {
				t.Fatalf("portalRemainingCents(%s) = %d, want 0", status, got)
			}
		}
	})
}

func ptrMoney(cents int64) *valueobjects.Money {
	m := valueobjects.NewMoney(cents)
	return &m
}
