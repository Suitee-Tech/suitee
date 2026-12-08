package services

import (
	"context"
	"io"
	"math"
	"strings"
	"testing"
	"time"

	"github.com/oginoino/toca/pkg/virusscan"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	"github.com/stretchr/testify/require"
)

func proposalTestDeal(status deal.ProposalStatus, counter *float64) *deal.Deal {
	return &deal.Deal{
		ID:        "deal-prop-1",
		TenantID:  "tenant-1",
		Type:      deal.TypeRent,
		Status:    deal.StatusProposal,
		Value:     3000,
		UpdatedAt: time.Date(2026, 12, 8, 10, 0, 0, 0, time.UTC),
		Parties: []deal.Party{
			{ID: "p-tenant", AccountID: "acc-tenant", Email: "tenant@example.com", Role: deal.PartyRoleTenant, IsPrimary: true},
			{ID: "p-owner", AccountID: "acc-owner", Email: "owner@example.com", Role: deal.PartyRoleOwner, IsPrimary: true},
			{ID: "p-opt", AccountID: "acc-opt", Email: "opt@example.com", Role: deal.PartyRoleGuarantor, IsPrimary: false},
		},
		Proposals: []deal.Proposal{
			{ID: "prop-1", Value: 3000, CounterValue: counter, Status: status},
		},
	}
}

type staleCASRepo struct {
	*portalTestRepo
	concurrent bool
}

func (r *staleCASRepo) UpdateIfUnchanged(ctx context.Context, d *deal.Deal, expected time.Time) error {
	if r.concurrent {
		return deal.ErrConcurrentModification
	}
	return r.portalTestRepo.UpdateIfUnchanged(ctx, d, expected)
}

func TestPortalProposal_RejectsClosedInvalidCounterUnauthorizedAndCAS(t *testing.T) {
	ctx := context.Background()

	// Closed proposals cannot be accepted or rejected.
	for _, st := range []deal.ProposalStatus{deal.ProposalStatusAccepted, deal.ProposalStatusRejected, deal.ProposalStatusDraft} {
		d := proposalTestDeal(st, nil)
		baseRepo := newInMemoryDealRepo(d)
		portalRepo := &portalTestRepo{inMemoryDealRepo: baseRepo, portalDeals: []*deal.Deal{d}}
		svc := NewDealService(baseRepo, nil, nil, nil, nil)
		svc.WithPortalRepository(portalRepo)

		_, err := svc.AcceptMyDealProposal(ctx, "acc-tenant", "tenant@example.com", d.ID, "prop-1")
		require.ErrorIs(t, err, ErrInvalidProposalState)

		_, err = svc.RejectMyDealProposal(ctx, "acc-tenant", "tenant@example.com", d.ID, "prop-1", "no", nil)
		require.ErrorIs(t, err, ErrInvalidProposalState)
	}

	// Non-positive or NaN counter_value is rejected before touching DB.
	dSent := proposalTestDeal(deal.ProposalStatusSent, nil)
	baseRepo := newInMemoryDealRepo(dSent)
	portalRepo := &portalTestRepo{inMemoryDealRepo: baseRepo, portalDeals: []*deal.Deal{dSent}}
	svc := NewDealService(baseRepo, nil, nil, nil, nil)
	svc.WithPortalRepository(portalRepo)

	for _, bad := range []float64{0, -100, math.NaN(), math.Inf(1)} {
		v := bad
		_, err := svc.RejectMyDealProposal(ctx, "acc-tenant", "tenant@example.com", dSent.ID, "prop-1", "bad", &v)
		require.ErrorIs(t, err, ErrInvalidCounterValue)
	}

	// Unauthorized role (e.g. Guarantor) cannot reject proposals.
	_, err := svc.RejectMyDealProposal(ctx, "acc-opt", "opt@example.com", dSent.ID, "prop-1", "no", nil)
	require.ErrorIs(t, err, ErrPortalProposalForbidden)

	// CAS conflict surfaces ErrConcurrentModification on Accept, Reject, and AcceptCounterOffer.
	casRepo := &staleCASRepo{portalTestRepo: portalRepo, concurrent: true}
	svc.WithPortalRepository(casRepo)
	_, err = svc.AcceptMyDealProposal(ctx, "acc-tenant", "tenant@example.com", dSent.ID, "prop-1")
	require.ErrorIs(t, err, deal.ErrConcurrentModification)

	_, err = svc.RejectMyDealProposal(ctx, "acc-tenant", "tenant@example.com", dSent.ID, "prop-1", "no", nil)
	require.ErrorIs(t, err, deal.ErrConcurrentModification)

	v := 2500.0
	dCounter := proposalTestDeal(deal.ProposalStatusCounter, &v)
	counterRepo := &staleCASRepo{
		portalTestRepo: &portalTestRepo{inMemoryDealRepo: newInMemoryDealRepo(dCounter)},
		concurrent:     true,
	}
	svcCounter := NewDealService(counterRepo, nil, nil, nil, nil)
	_, err = svcCounter.AcceptCounterOffer(ctx, dCounter.TenantID, dCounter.ID, "prop-1", "admin-1", "admin@toca.dev")
	require.ErrorIs(t, err, deal.ErrConcurrentModification)
}

type largeStreamReader struct {
	remaining int64
}

func (l *largeStreamReader) Read(p []byte) (int, error) {
	if l.remaining <= 0 {
		return 0, io.EOF
	}
	n := len(p)
	if int64(n) > l.remaining {
		n = int(l.remaining)
	}
	for i := 0; i < n; i++ {
		p[i] = 'A'
	}
	l.remaining -= int64(n)
	return n, nil
}

type oversizedPresignedStorage struct {
	*downloadableStorage
	actualBytes int64
}

func (s *oversizedPresignedStorage) Download(_ context.Context, _, _ string) (io.ReadCloser, string, int64, error) {
	return io.NopCloser(&largeStreamReader{remaining: s.actualBytes}), "application/pdf", s.actualBytes, nil
}

func TestPortalChecklist_RejectsCrossPartyUploadAndOversizedPresignedStream(t *testing.T) {
	ctx := context.Background()

	stored := &deal.Deal{
		ID:       "deal-1",
		TenantID: "tenant-1",
		Status:   deal.StatusAnalysis,
		Parties: []deal.Party{
			{ID: "party-victim", AccountID: "acc-victim", Email: "victim@example.com", Role: deal.PartyRoleTenant},
			{ID: "party-attacker", AccountID: "acc-attacker", Email: "attacker@example.com", Role: deal.PartyRoleOwner},
		},
		Checklist: []deal.ChecklistItem{
			{ID: "item-victim", PartyID: "party-victim", Name: "RG", Status: deal.ChecklistPending},
		},
	}
	appRepo := &appPoolRepo{inMemoryDealRepo: newInMemoryDealRepo(stored)}
	portalRepo := &portalTestRepo{inMemoryDealRepo: appRepo.inMemoryDealRepo, portalDeals: []*deal.Deal{stored}}
	stor := &downloadableStorage{
		presignedURL: "https://storage.example/put",
		objects:      map[string][]byte{"toca-documents/tenant-1/checklist/deal-1/obj.pdf": []byte("ok")},
	}
	svc := NewDealService(appRepo, nil, nil, nil, stor)
	svc.WithPortalRepository(portalRepo)
	svc.WithVirusScanner(&portalScannerStub{clean: true})

	_, err := svc.GetMyChecklistItemUploadURL(ctx, "acc-attacker", "attacker@example.com", "deal-1", "item-victim", "rg.pdf", "application/pdf", 10)
	require.ErrorIs(t, err, ErrPortalAccessDenied)

	_, err = svc.UploadMyChecklistItem(ctx, "acc-attacker", "attacker@example.com", "Attacker", "deal-1", "item-victim", "rg.pdf", "application/pdf", 2, strings.NewReader("ok"))
	require.ErrorIs(t, err, ErrPortalAccessDenied)

	_, err = svc.CompleteMyChecklistItemUpload(ctx, "acc-attacker", "attacker@example.com", "Attacker", "deal-1", "item-victim", "tenant-1/checklist/deal-1/obj.pdf", "rg.pdf", "application/pdf", 2)
	require.ErrorIs(t, err, ErrPortalAccessDenied)

	// Presigned stream lying about size=10 while object actually exceeds MaxUploadBytes must fail and delete object.
	bigStor := &oversizedPresignedStorage{downloadableStorage: &downloadableStorage{}, actualBytes: virusscan.MaxUploadBytes + 128}
	storedOpen := &deal.Deal{
		ID:       "deal-1",
		TenantID: "tenant-1",
		Status:   deal.StatusAnalysis,
		Checklist: []deal.ChecklistItem{
			{ID: "item-1", Name: "Shared", Status: deal.ChecklistPending},
		},
	}
	appRepo2 := &appPoolRepo{inMemoryDealRepo: newInMemoryDealRepo(storedOpen)}
	portalRepo2 := &portalTestRepo{inMemoryDealRepo: appRepo2.inMemoryDealRepo, portalDeals: []*deal.Deal{storedOpen}}
	svc2 := NewDealService(appRepo2, nil, nil, nil, bigStor)
	svc2.WithPortalRepository(portalRepo2)
	svc2.WithVirusScanner(&portalScannerStub{clean: true})

	_, err = svc2.CompleteMyChecklistItemUpload(ctx, "acc-1", "client@example.com", "Client",
		"deal-1", "item-1", "tenant-1/checklist/deal-1/huge.pdf", "huge.pdf", "application/pdf", 10)
	require.ErrorIs(t, err, virusscan.ErrFileTooLarge)
	require.Contains(t, bigStor.deleted, "toca-documents/tenant-1/checklist/deal-1/huge.pdf")
}
