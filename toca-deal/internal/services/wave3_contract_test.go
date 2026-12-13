package services_test

import (
	"context"
	"errors"
	"math"
	"testing"
	"time"

	"github.com/oginoino/toca/pkg/indices"
	"github.com/oginoino/toca/toca-deal/internal/domain/contract"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	service "github.com/oginoino/toca/toca-deal/internal/services"
)

type failingUpdateContractRepo struct {
	*trackingContractRepo
	failID string
}

func (r *failingUpdateContractRepo) Update(ctx context.Context, c *contract.Contract) error {
	if c != nil && c.ID == r.failID {
		return errors.New("simulated update failure")
	}
	return r.trackingContractRepo.Update(ctx, c)
}

func (r *failingUpdateContractRepo) UpdateIfUnchanged(ctx context.Context, c *contract.Contract, expected time.Time) error {
	if c != nil && c.ID == r.failID {
		return errors.New("simulated update failure")
	}
	return r.trackingContractRepo.UpdateIfUnchanged(ctx, c, expected)
}

func TestAmendContract_RollsBackDraftWhenOriginalUpdateFails(t *testing.T) {
	orig := buildActiveContract(t)
	base := newTrackingContractRepo(orig)
	repo := &failingUpdateContractRepo{trackingContractRepo: base, failID: orig.ID}
	svc := service.NewContractService(repo, &mockDealRepo{}, &capturingEventBus{}, nil)

	_, err := svc.AmendContract(context.Background(), orig.TenantID, orig.ID, service.AmendContractRequest{
		Reason: "reajuste extraordinário",
		Value:  2500,
	})
	if err == nil {
		t.Fatal("expected AmendContract to fail when saving original contract fails")
	}
	// Verify only the original remains in repo (draft child was rolled back).
	all, _ := repo.GetByDealID(context.Background(), orig.TenantID, orig.DealID)
	for _, c := range all {
		if c.ID != orig.ID {
			t.Fatalf("orphan amendment %s remained in repository after rollback failure", c.ID)
		}
	}
}

type stubAutoQuoteFetcher struct {
	quotes map[int]float64
	calls  []int
}

func (f *stubAutoQuoteFetcher) FetchAccumulated12M(_ context.Context, seriesCode int) (float64, error) {
	f.calls = append(f.calls, seriesCode)
	v, ok := f.quotes[seriesCode]
	if !ok {
		return 0, errors.New("unavailable")
	}
	return v, nil
}

func TestRunAutoReadjustments_UsesPerContractAdjustIndexQuote(t *testing.T) {
	today := time.Date(2026, 6, 1, 0, 0, 0, 0, time.UTC)

	cIGPM := buildActiveContract(t)
	cIGPM.ID = "c-igpm"
	cIGPM.AutoAdjust = true
	cIGPM.NextAdjustment = "2026-05-15"
	cIGPM.AdjustIndex = "IGPM"
	cIGPM.Value = 1000

	cIPCA := buildActiveContract(t)
	cIPCA.ID = "c-ipca"
	cIPCA.AutoAdjust = true
	cIPCA.NextAdjustment = "2026-05-20"
	cIPCA.AdjustIndex = "IPCA"
	cIPCA.Value = 1000

	repo := newTrackingContractRepo(cIGPM, cIPCA)
	fetcher := &stubAutoQuoteFetcher{
		quotes: map[int]float64{
			indices.SeriesIGPM: 3.0,
			indices.SeriesIPCA: 7.5,
		},
	}
	svc := service.NewContractService(repo, &mockDealRepo{}, &capturingEventBus{}, nil).
		WithAutoReadjustQuoteFetcher(fetcher)

	count, err := svc.RunAutoReadjustments(context.Background(), today, 1.0)
	if err != nil {
		t.Fatalf("RunAutoReadjustments() error = %v", err)
	}
	if count != 2 {
		t.Fatalf("count = %d, want 2", count)
	}
	gotIGPM, _ := repo.GetByID(context.Background(), "tenant-1", "c-igpm")
	gotIPCA, _ := repo.GetByID(context.Background(), "tenant-1", "c-ipca")
	if math.Abs(gotIGPM.Value-1030) > 0.01 {
		t.Fatalf("IGPM contract Value = %.2f, want 1030.00", gotIGPM.Value)
	}
	if math.Abs(gotIPCA.Value-1075) > 0.01 {
		t.Fatalf("IPCA contract Value = %.2f, want 1075.00", gotIPCA.Value)
	}
}

func TestReadjustContract_UpdatesNextAdjustmentWhenOmitted(t *testing.T) {
	c := buildActiveContract(t)
	c.Value = 2000
	c.NextAdjustment = "2026-05-01"
	repo := newTrackingContractRepo(c)
	svc := service.NewContractService(repo, &mockDealRepo{}, &capturingEventBus{}, nil)

	updated, err := svc.ReadjustContract(context.Background(), "tenant-1", c.ID, service.ReadjustContractRequest{
		IndexName:     "IPCA",
		IndexValue:    5,
		EffectiveFrom: time.Date(2026, 6, 1, 0, 0, 0, 0, time.UTC),
	})
	if err != nil {
		t.Fatalf("ReadjustContract() error = %v", err)
	}
	if updated.NextAdjustment != "2027-05-01" {
		t.Fatalf("NextAdjustment = %q, want 2027-05-01 when due and omitted", updated.NextAdjustment)
	}
}

type servicePoolOnlyContractRepo struct {
	mockContractRepo
	svcList []*contract.Contract
}

func (r *servicePoolOnlyContractRepo) GetByDealID(_ context.Context, _, _ string) ([]*contract.Contract, error) {
	// Simulate RLS hiding rows on the application pool.
	return nil, nil
}

func (r *servicePoolOnlyContractRepo) GetByDealIDService(_ context.Context, _, _ string) ([]*contract.Contract, error) {
	return r.svcList, nil
}

type servicePoolOnlyDocLookup struct {
	stubPortalDocsLookup
	serviceURL string
}

func (s *servicePoolOnlyDocLookup) EnsureSignedPDFURL(_ context.Context, _, _ string) (string, error) {
	return "", nil
}

func (s *servicePoolOnlyDocLookup) EnsureSignedPDFURLService(_ context.Context, _, _ string) (string, error) {
	return s.serviceURL, nil
}

func TestGetPortalSignatureView_UsesServicePoolInterfaces(t *testing.T) {
	c := sampleSignedContract()
	c.Status = contract.StatusActive
	d, _ := deal.New(deal.TypeRent, "prop-1", "owner-1", "cust-1", "broker-1", 2500, "tenant-1")

	repo := &servicePoolOnlyContractRepo{svcList: []*contract.Contract{c}}
	svc := service.NewContractService(repo, &mockDealRepo{d: d}, &recordingBus{}, nil)
	svc.WithDocumentSyncer(&servicePoolOnlyDocLookup{serviceURL: "https://minio.local/signed-service.pdf"})

	view, err := svc.GetPortalSignatureView(context.Background(), "tenant-1", "deal-1", "inq@x.com")
	if err != nil {
		t.Fatalf("GetPortalSignatureView() error = %v", err)
	}
	if view.ContractID != c.ID || view.SignedDocURL != "https://minio.local/signed-service.pdf" {
		t.Fatalf("unexpected view %+v (wanted ContractID=%s and service URL)", view, c.ID)
	}
}
