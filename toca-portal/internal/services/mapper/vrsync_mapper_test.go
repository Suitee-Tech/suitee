package mapper

import (
	"strings"
	"testing"
	"unicode/utf8"
)

func TestGenerateVRSyncFeed_RuneSafeUTF8TruncationAndPadding(t *testing.T) {
	longTitle := strings.Repeat("Apartamento São João ", 8) + "🏠🏡" // > 100 runes with multi-byte accents & emoji
	shortDesc := "Casa térrea"                                      // 11 runes, >11 bytes

	prop := PropertyData{
		ID:          "prop-utf8-1",
		Title:       longTitle,
		Description: shortDesc,
		ListingType: "sale",
		PropertyType: "apartment",
		Address: AddressData{
			City:  "São Paulo",
			State: "SP",
		},
		Pricing: PricingData{
			SalePrice: &MoneyData{CurrentAmount: 450000},
		},
		Media: MediaData{
			Images: []ImageData{
				{URL: "https://cdn.example.com/" + strings.Repeat("a", 220) + ".jpg"},
				{URL: "https://cdn.example.com/" + strings.Repeat("é", 230) + ".jpg"}, // > 255 runes -> skipped
			},
		},
	}

	listing, err := mapPropertyToListing(prop, "Toca", "contato@toca.test", "11999999999", "STANDARD")
	if err != nil {
		t.Fatalf("mapPropertyToListing failed: %v", err)
	}

	if !utf8.ValidString(listing.Title) {
		t.Fatalf("title is not valid UTF-8: %q", listing.Title)
	}
	if got := utf8.RuneCountInString(listing.Title); got != 100 {
		t.Fatalf("expected truncated title of 100 runes, got %d (%q)", got, listing.Title)
	}

	if !utf8.ValidString(listing.Details.Description) {
		t.Fatalf("description is not valid UTF-8: %q", listing.Details.Description)
	}
	if got := utf8.RuneCountInString(listing.Details.Description); got != 50 {
		t.Fatalf("expected padded description of 50 runes, got %d", got)
	}

	// Long description (> 3000 runes with multi-byte accents)
	prop.Title = "Apto" // < 10 runes -> padded with " - Imovel"
	prop.Description = strings.Repeat("Área ", 700)
	listingLong, err := mapPropertyToListing(prop, "Toca", "contato@toca.test", "11999999999", "STANDARD")
	if err != nil {
		t.Fatalf("mapPropertyToListing (long desc) failed: %v", err)
	}
	if !utf8.ValidString(listingLong.Details.Description) {
		t.Fatalf("long description is not valid UTF-8")
	}
	if got := utf8.RuneCountInString(listingLong.Details.Description); got != 3000 {
		t.Fatalf("expected 3000 runes, got %d", got)
	}
	if got := len(listingLong.Media.Item); got != 1 {
		t.Fatalf("expected 1 valid image (second >255 runes skipped), got %d", got)
	}
	if !strings.HasSuffix(listingLong.Title, " - Imovel") {
		t.Fatalf("expected short title suffix, got %q", listingLong.Title)
	}
}

func TestMapDetails_Warranties(t *testing.T) {
	prop := PropertyData{
		ID:           "prop-w-1",
		Title:        "Apartamento Locação",
		Description:  "Apartamento ensolarado próximo ao metrô com dois quartos e vaga.",
		ListingType:  "rent",
		PropertyType: "apartment",
		Pricing: PricingData{
			RentPrice: &MoneyData{CurrentAmount: 3000},
		},
		AcceptedGuarantees: []string{
			"SEGURO_FIANCA",
			"GARANTIA_DIGITAL", // maps to INSURANCE_GUARANTEE -> deduplicated
			"FIADOR",
			"CAUCAO",
			"TITULO_CAPITALIZACAO",
			"CARTA_FIANCA_BANCARIA",
			"SEM_GARANTIA", // omitted in VrSync <Warranties>
		},
	}

	listing, err := mapPropertyToListing(prop, "Toca", "contato@toca.test", "11999999999", "STANDARD")
	if err != nil {
		t.Fatalf("mapPropertyToListing failed: %v", err)
	}
	if listing.Details.Warranties == nil {
		t.Fatalf("expected Warranties to be populated")
	}
	want := []string{
		"INSURANCE_GUARANTEE",
		"GUARANTOR",
		"SECURITY_DEPOSIT",
		"CAPITALIZATION_BONDS",
		"GUARANTEE_LETTER",
	}
	got := listing.Details.Warranties.Warranty
	if len(got) != len(want) {
		t.Fatalf("expected %v, got %v", want, got)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("index %d: expected %q, got %q", i, want[i], got[i])
		}
	}
}
