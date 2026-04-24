package lead

import "testing"

func TestDeriveTags_OrderStableAndDedup(t *testing.T) {
	l := &Lead{
		Source: LeadSourceZAP,
		Role:   ClientRoleBuyer,
		PropertyInterest: &LeadProperty{
			Type:              PropertyTypeApartment,
			PreferredLocation: "Alphaville - Barueri, Alphaville",
			PriceRange:        PriceRange{Min: 100_000, Max: 900_000},
		},
	}

	tags := l.DeriveTags()
	wantPrefix := []string{"ZAP_IMOVEIS", "BUYER", "APARTMENT", "HIGH_PRICE", "ALPHAVILLE", "BARUERI"}
	if len(tags) < len(wantPrefix) {
		t.Fatalf("expected at least %d tags, got %d: %#v", len(wantPrefix), len(tags), tags)
	}
	for i := range wantPrefix {
		if tags[i] != wantPrefix[i] {
			t.Fatalf("expected tags[%d]=%q, got %q (%#v)", i, wantPrefix[i], tags[i], tags)
		}
	}
}

func TestDeriveTags_EmptyLead(t *testing.T) {
	l := &Lead{}
	tags := l.DeriveTags()
	if len(tags) != 0 {
		t.Fatalf("expected no tags, got %#v", tags)
	}
}

