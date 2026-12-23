package fiscal

import (
	"testing"

	"github.com/oginoino/toca/pkg/domain/valueobjects"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
)

func TestIsValidRentalCTribNac(t *testing.T) {
	for _, code := range []string{"", "99.03.01", "99.03.02", "99.03.03", "99.03.04", "99.03.05"} {
		if !IsValidRentalCTribNac(code) {
			t.Errorf("expected %q to be valid", code)
		}
	}
	for _, code := range []string{"99.03.00", "99.03.06", "99.04.01", "17.12"} {
		if IsValidRentalCTribNac(code) {
			t.Errorf("expected %q to be invalid", code)
		}
	}
}

func TestClassifyChargeForNfse_SeparatesRentReimbursementsAndAdminFee(t *testing.T) {
	ch := &charge.Charge{
		Type:   charge.TypeRent,
		Amount: valueobjects.NewMoney(450000),
		LineItems: []charge.LineItem{
			{Description: "Aluguel mensal", AmountCents: 300000, SourceType: "rental_base"},
			{Description: "Condomínio", AmountCents: 80000, SourceType: "rental_bundled_item", SourceID: "condominio"},
			{Description: "IPTU", AmountCents: 40000, SourceType: "rental_bundled_item", SourceID: "iptu"},
			{Description: "Taxa de administração", AmountCents: 30000, SourceType: "rental_bundled_item", SourceID: "admin_fee"},
		},
	}

	got := ClassifyChargeForNfse(ch)
	if !got.HasExplicitSeparation {
		t.Fatalf("expected explicit separation")
	}
	if got.TaxableRentCents != 300000 {
		t.Fatalf("taxable rent = %d, want 300000", got.TaxableRentCents)
	}
	if got.ReimbursementCents != 120000 {
		t.Fatalf("reimbursements = %d, want 120000", got.ReimbursementCents)
	}
	if got.AdminFeeExcludedCents != 30000 {
		t.Fatalf("admin fee excluded = %d, want 30000", got.AdminFeeExcludedCents)
	}
	if len(got.Reimbursements) != 2 {
		t.Fatalf("expected 2 reimbursement items, got %d", len(got.Reimbursements))
	}
}

func TestClassifyChargeForNfse_FlagsUnseparatedRentCharge(t *testing.T) {
	ch := &charge.Charge{
		Type:        charge.TypeRent,
		Amount:      valueobjects.NewMoney(350000),
		Description: "Aluguel + condomínio",
	}

	got := ClassifyChargeForNfse(ch)
	if got.HasExplicitSeparation {
		t.Fatalf("expected HasExplicitSeparation=false when LineItems is empty on RENT charge")
	}
	if got.TaxableRentCents != 350000 {
		t.Fatalf("taxable rent = %d, want 350000", got.TaxableRentCents)
	}
}
