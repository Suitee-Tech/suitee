package services

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/domain/valueobjects"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/fiscal"
	"github.com/oginoino/toca/toca-financial/internal/providers"
)

type stubChargeReader struct {
	items []*charge.Charge
}

func (r stubChargeReader) List(_ context.Context, _, _, _, _ string, _, _ int64) ([]*charge.Charge, int64, error) {
	return r.items, int64(len(r.items)), nil
}

type capturingNfseProvider struct {
	last providers.NfseIssueInput
}

func (p *capturingNfseProvider) IssueNfse(_ context.Context, in providers.NfseIssueInput) (*providers.NfseReceipt, error) {
	p.last = in
	return &providers.NfseReceipt{AuthorityNumber: "NAT-001", AuthorityURL: "https://example.test/pdf", XMLURL: "https://example.test/xml"}, nil
}

func TestIssueNfseWithOptions_PropagatesDocumentAndDisablesISSQNForGroup99(t *testing.T) {
	repo := &fiscalRepoStub{}
	prov := &capturingNfseProvider{}
	svc := NewFiscalService(repo).WithNfseProvider(prov)

	got, err := svc.IssueNfseWithOptions(context.Background(), "t1", IssueNfseOptions{
		ReferenceMonth:      "2027-01",
		RecipientID:         "Locatário Teste",
		RecipientDocument:   "12345678909",
		ContractID:          "ctr-1",
		ChargeID:            "chg-1",
		PropertyID:          "prop-1",
		CTribNac:            "99.03.01",
		Amount:              3200,
		TaxableAmount:       3000,
		ReimbursementAmount: 200,
		ServiceDescription:  "Locação residencial",
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if got.RecipientDocument != "12345678909" || prov.last.RecipientDocument != "12345678909" {
		t.Fatalf("recipient document not propagated: nfse=%q provider=%q", got.RecipientDocument, prov.last.RecipientDocument)
	}
	if got.ISSQNApplicable == nil || *got.ISSQNApplicable {
		t.Fatalf("expected ISSQNApplicable=false for 99.03.01, got %v", got.ISSQNApplicable)
	}
	if prov.last.CTribNac != "99.03.01" || prov.last.ContractID != "ctr-1" {
		t.Fatalf("unexpected provider metadata: %+v", prov.last)
	}

	if _, err := svc.IssueNfseWithOptions(context.Background(), "t1", IssueNfseOptions{
		ReferenceMonth:     "2027-01",
		RecipientID:        "Locatário Teste",
		CTribNac:           "99.99.99",
		Amount:             100,
		ServiceDescription: "Inválido",
	}); !errors.Is(err, fiscal.ErrInvalidCTribNac) {
		t.Fatalf("expected ErrInvalidCTribNac, got %v", err)
	}
}

func TestGetReadiness2027_ClassifiesContractsChargesAndPFOwners(t *testing.T) {
	t.Setenv("INTERNAL_API_KEY", "test-key")
	dealSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"data": []clients.ContractDTO{
				{ID: "c1", DisplayID: "CTR-1", PropertyID: "p1", PropertyTitle: "Apto 1", RentalFiscalCode: "99.03.01"},
				{ID: "c2", DisplayID: "CTR-2", PropertyID: "p2", PropertyTitle: "Casa 2"},
				{ID: "c3", DisplayID: "CTR-3", PropertyID: "p3", PropertyTitle: "Sala 3", RentalFiscalCode: "99.03.04", HasMixedISSQNService: true},
			},
		})
	}))
	defer dealSrv.Close()

	crmSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.Contains(r.URL.Path, "owner-pf-high"):
			_ = json.NewEncoder(w).Encode(map[string]any{"data": map[string]any{"id": "owner-pf-high", "name": "Maria PF", "documentation": "12345678909"}})
		case strings.Contains(r.URL.Path, "owner-pj"):
			_ = json.NewEncoder(w).Encode(map[string]any{"data": map[string]any{"id": "owner-pj", "name": "Imob PJ", "documentation": "12345678000190"}})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer crmSrv.Close()

	dealClient := &clients.DealClient{BaseClient: clients.NewBaseClient(dealSrv.URL)}
	crmClient := &clients.CrmClient{BaseClient: clients.NewBaseClient(crmSrv.URL)}
	charges := stubChargeReader{
		items: []*charge.Charge{
			// 4 imóveis distintos, > R$ 240k de aluguel base (IPTU excluído)
			{ID: "ch1", OwnerID: "owner-pf-high", PropertyID: "p1", Type: charge.TypeRent, ReferenceMonth: "2026-01", Amount: valueobjects.NewMoney(7000000), LineItems: []charge.LineItem{{Description: "Aluguel", AmountCents: 6500000, SourceType: "rental_base"}, {Description: "IPTU", AmountCents: 500000, SourceType: "rental_bundled_item", SourceID: "iptu"}}},
			{ID: "ch2", OwnerID: "owner-pf-high", PropertyID: "p2", Type: charge.TypeRent, ReferenceMonth: "2026-02", Amount: valueobjects.NewMoney(6500000), LineItems: []charge.LineItem{{Description: "Aluguel", AmountCents: 6500000, SourceType: "rental_base"}}},
			{ID: "ch3", OwnerID: "owner-pf-high", PropertyID: "p3", Type: charge.TypeRent, ReferenceMonth: "2026-03", Amount: valueobjects.NewMoney(6500000), LineItems: []charge.LineItem{{Description: "Aluguel", AmountCents: 6500000, SourceType: "rental_base"}}},
			{ID: "ch4", OwnerID: "owner-pf-high", PropertyID: "p4", Type: charge.TypeRent, ReferenceMonth: "2026-04", Amount: valueobjects.NewMoney(6500000)}, // sem LineItems -> flagged
			{ID: "ch5", OwnerID: "owner-pj", PropertyID: "p5", Type: charge.TypeRent, ReferenceMonth: "2026-04", Amount: valueobjects.NewMoney(99000000), LineItems: []charge.LineItem{{Description: "Aluguel", AmountCents: 99000000, SourceType: "rental_base"}}},
		},
	}

	svc := NewFiscalService(&fiscalRepoStub{}).WithDealClient(dealClient).WithCrmClient(crmClient).WithChargeReader(charges)
	rep, err := svc.GetReadiness2027(context.Background(), "t1", 2026)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if rep.EffectiveDate != "2027-01-01" {
		t.Fatalf("effective_date = %q, want 2027-01-01", rep.EffectiveDate)
	}
	if rep.Summary.TotalRentalContracts != 3 || rep.Summary.ClassifiedContracts != 1 || rep.Summary.MissingFiscalCode != 1 || rep.Summary.MixedServiceContracts != 1 {
		t.Fatalf("unexpected contract summary: %+v", rep.Summary)
	}
	if rep.Summary.ChargesMissingBreakdown != 1 {
		t.Fatalf("charges_missing_breakdown = %d, want 1", rep.Summary.ChargesMissingBreakdown)
	}
	if rep.Summary.PFOwnersEvaluated != 1 || rep.Summary.PFOwnersAboveThreshold != 1 {
		t.Fatalf("unexpected PF summary (PJ must be excluded): %+v", rep.Summary)
	}
	if rep.PFOwnersWatch[0].AnnualGrossRent != 260000 {
		t.Fatalf("PF annual gross rent = %.2f, want 260000.00 (IPTU excluded)", rep.PFOwnersWatch[0].AnnualGrossRent)
	}
	if rep.PFOwnersWatch[0].DocumentMasked == "12345678909" {
		t.Fatalf("CPF must be masked in readiness report")
	}
}

func TestGetReadiness2027_ReportsMissingIntegrationsExplicitly(t *testing.T) {
	svc := NewFiscalService(&fiscalRepoStub{})
	rep, err := svc.GetReadiness2027(context.Background(), "t1", 2026)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if rep.DataSources.DealsLoaded || rep.DataSources.CRMLoaded || rep.DataSources.ChargesLoaded {
		t.Fatalf("expected all data sources false, got %+v", rep.DataSources)
	}
	if len(rep.Warnings) < 3 {
		t.Fatalf("expected explicit warnings for missing data sources, got %v", rep.Warnings)
	}
}
