package services

import (
	"testing"
	"time"

	"github.com/oginoino/toca/pkg/clients"
)

func TestMapPortalChargesInLocation_ProvenanceAndBRTDueDay(t *testing.T) {
	loc, err := time.LoadLocation("America/Sao_Paulo")
	if err != nil {
		t.Fatalf("load tz: %v", err)
	}
	// 2027-01-10 22:30 BRT == 2027-01-11 01:30 UTC (still due day in BRT!)
	now := time.Date(2027, time.January, 11, 1, 30, 0, 0, time.UTC)
	due := time.Date(2027, time.January, 10, 12, 0, 0, 0, time.UTC)

	got := mapPortalChargesInLocation([]*clients.Charge{
		{
			ID:                   "chg-open",
			Status:               "PENDING",
			DueDate:              due,
			Amount:               3000,
			TotalAmount:          3000,
			RemainingAmountCents: 300000,
		},
		{
			ID:                   "chg-cancelled",
			Status:               "CANCELLED",
			DueDate:              due,
			Amount:               2500,
			TotalAmount:          2500,
			RemainingAmountCents: 250000,
		},
		{
			ID:              "chg-gw-paid",
			Status:          "PAID",
			DueDate:         due,
			Amount:          1000,
			TotalAmount:     1000,
			PaymentSource:   "gateway",
			PaymentProvider: "Asaas",
			PSPReceiptURL:   "https://asaas.com/comprovantes/pay_1",
		},
		{
			ID:              "chg-gw-http",
			Status:          "PAID",
			DueDate:         due,
			Amount:          1000,
			TotalAmount:     1000,
			PaymentSource:   "gateway",
			PaymentProvider: "Stripe",
			PSPReceiptURL:   "http://insecure.example/receipt",
		},
	}, now, loc)

	if got[0].DaysOverdue != 0 {
		t.Fatalf("expected 0 days overdue at 22:30 BRT on due day, got %d", got[0].DaysOverdue)
	}
	if got[1].RemainingAmountCents != 0 {
		t.Fatalf("expected cancelled remaining=0, got %d", got[1].RemainingAmountCents)
	}
	if got[2].PaymentSource != "gateway" || got[2].PaymentProvider != "Asaas" || got[2].PSPReceiptURL != "https://asaas.com/comprovantes/pay_1" {
		t.Fatalf("unexpected provenance on chg-gw-paid: %+v", got[2])
	}
	if got[3].PSPReceiptURL != "" {
		t.Fatalf("expected insecure receipt URL cleared, got %q", got[3].PSPReceiptURL)
	}
}
