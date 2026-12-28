package services

import (
	"context"
	"io"
	"strings"
	"testing"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	"github.com/stretchr/testify/require"
)

func TestGetPortalChecklistItemDownloadURL_UsesPortalRepository(t *testing.T) {
	stored := &deal.Deal{
		ID:       "deal-dl-1",
		TenantID: "tenant-1",
		Checklist: []deal.ChecklistItem{
			{ID: "item-dl", Name: "RG", Status: deal.ChecklistUploaded, StorageKey: "tenant-1/checklist/deal-dl-1/rg.pdf"},
		},
	}
	appRepo := &appPoolRepo{inMemoryDealRepo: newInMemoryDealRepo(stored)}
	portalRepo := &portalTestRepo{inMemoryDealRepo: appRepo.inMemoryDealRepo, portalDeals: []*deal.Deal{stored}}
	st := &downloadableStorage{}

	svc := NewDealService(appRepo, nil, nil, nil, st)
	svc.WithPortalRepository(portalRepo)

	// Operator path falls through appRepo -> returns not found when RLS hides row.
	if _, err := svc.GetChecklistItemDownloadURL(context.Background(), "tenant-1", "deal-dl-1", "", "item-dl"); err == nil {
		t.Fatal("expected operator path without claims (appPoolRepo returning nil) to fail")
	}

	// Portal path reads through portalRepo cleanly.
	url, err := svc.GetPortalChecklistItemDownloadURL(context.Background(), "tenant-1", "deal-dl-1", "item-dl")
	require.NoError(t, err)
	require.Equal(t, "https://storage.example/get", url)
}

func TestPortalChecklistUpload_RejectsUnsafeMIMEAndMetadata(t *testing.T) {
	scanner := &portalScannerStub{clean: true}
	svc, _, storage := portalUploadFixture(t, scanner, map[string][]byte{
		"toca-documents/tenant-1/checklist/deal-1/bad.pdf":  []byte("<html><script>alert(1)</script></html>"),
		"toca-documents/tenant-1/checklist/deal-1/fake.jpg": []byte("plain image"),
	})

	_, err := svc.GetMyChecklistItemUploadURL(context.Background(), "acc-1", "cliente@example.com", "deal-1", "item-1", "payload.html", "text/html", 100)
	require.ErrorIs(t, err, ErrInvalidUploadMetadata)

	_, err = svc.UploadMyChecklistItem(context.Background(), "acc-1", "cliente@example.com", "Cliente",
		"deal-1", "item-1", "evil.pdf", "application/pdf", 38, strings.NewReader("<html><script>alert(1)</script></html>"))
	require.ErrorIs(t, err, ErrInvalidUploadMetadata)
	require.Zero(t, storage.uploadCalls)

	_, err = svc.CompleteMyChecklistItemUpload(context.Background(), "acc-1", "cliente@example.com", "Cliente",
		"deal-1", "item-1", "tenant-1/checklist/deal-1/bad.pdf", "bad.pdf", "application/pdf", 38)
	require.ErrorIs(t, err, ErrInvalidUploadMetadata)
	require.Contains(t, storage.deleted, "toca-documents/tenant-1/checklist/deal-1/bad.pdf")

	_, err = svc.CompleteMyChecklistItemUpload(context.Background(), "acc-1", "cliente@example.com", "Cliente",
		"deal-1", "item-1", "tenant-1/checklist/deal-1/fake.jpg", "doc.pdf", "application/pdf", 10)
	require.ErrorIs(t, err, ErrInvalidUploadMetadata)
}

func TestUpdateMyChecklistPartyFields_CASConflict(t *testing.T) {
	seed := &deal.Deal{
		ID:       "deal-cas-1",
		TenantID: "tenant-1",
		Status:   deal.StatusAnalysis,
		Parties: []deal.Party{
			{ID: "p-1", AccountID: "acc-1", Email: "cliente@example.com", Name: "Cliente Um", Role: deal.PartyRoleBuyer},
		},
		Checklist: []deal.ChecklistItem{
			{
				ID:          "item-1",
				PartyID:     "p-1",
				RequestMode: deal.RequestModeForm,
				Status:      deal.ChecklistPending,
				RequestedFields: []deal.ChecklistRequestedField{
					{Key: "full_name", Label: "Nome completo", Required: true},
				},
			},
		},
	}
	mem := newInMemoryDealRepo(seed)
	portalRepo := &portalTestRepo{inMemoryDealRepo: mem, portalDeals: []*deal.Deal{seed}}
	casRepo := &staleCASRepo{portalTestRepo: portalRepo, concurrent: true}

	svc := NewDealService(mem, nil, nil, nil, nil)
	svc.WithPortalRepository(casRepo)

	_, err := svc.UpdateMyChecklistPartyFields(context.Background(), "acc-1", "cliente@example.com", "deal-cas-1", "item-1", "Novo Nome", "", "", "", nil)
	require.ErrorIs(t, err, deal.ErrConcurrentModification)
}

func TestUpdateStatusAuthorized_ConvertedTargetStatusHonorsApprovalPolicy(t *testing.T) {
	d := dealReadyForContract()
	d.Status = deal.StatusContract
	d.Value = 800_000

	repo := newInMemoryDealRepo(d)
	svc := NewDealService(repo, nil, nil, nil, nil)
	svc.WithApprovalPolicyProvider(&staticPolicyProvider{
		policy: clients.ApprovalPolicy{
			Enabled:        true,
			ThresholdBRL:   500_000,
			TargetStatuses: []string{string(deal.StatusConverted)},
		},
	})

	_, err := svc.UpdateStatusAuthorized(context.Background(), d.TenantID, d.ID, "", deal.StatusConverted, "user-1", "", false)
	require.ErrorIs(t, err, ErrApprovalRequired)
}

type staticPolicyProvider struct {
	policy clients.ApprovalPolicy
}

func (p *staticPolicyProvider) GetApprovalPolicy(_ context.Context, _ string) (clients.ApprovalPolicy, error) {
	return p.policy, nil
}

func TestDownloadChecklistItem_StreamsFromDownloadService(t *testing.T) {
	pdfBytes := []byte("%PDF-1.4 checklist stream")
	stored := &deal.Deal{
		ID:       "deal-stream-1",
		TenantID: "tenant-1",
		Parties: []deal.Party{
			{ID: "party-1", AccountID: "acct-1", Email: "cliente@example.com", Role: deal.PartyRoleTenant, IsPrimary: true},
		},
		Checklist: []deal.ChecklistItem{
			{
				ID:          "item-1",
				Name:        "RG/CNH",
				PartyID:     "party-1",
				Status:      deal.ChecklistUploaded,
				StorageKey:  "tenant-1/checklist/deal-stream-1/rg.pdf",
				FileName:    "rg.pdf",
				ContentType: "application/pdf",
			},
		},
	}
	mem := newInMemoryDealRepo(stored)
	portalRepo := &portalTestRepo{inMemoryDealRepo: mem, portalDeals: []*deal.Deal{stored}}
	st := &downloadableStorage{
		objects: map[string][]byte{
			"toca-documents/tenant-1/checklist/deal-stream-1/rg.pdf": pdfBytes,
		},
	}
	svc := NewDealService(mem, nil, nil, nil, st)
	svc.WithPortalRepository(portalRepo)

	opFile, opFallback, err := svc.DownloadChecklistItem(context.Background(), "tenant-1", "deal-stream-1", "", "item-1")
	require.NoError(t, err)
	require.Empty(t, opFallback)
	require.NotNil(t, opFile)
	got, err := io.ReadAll(opFile.Body)
	_ = opFile.Body.Close()
	require.NoError(t, err)
	require.Equal(t, pdfBytes, got)
	require.Equal(t, "rg.pdf", opFile.Filename)

	portalFile, portalFallback, err := svc.DownloadPortalChecklistItem(context.Background(), "tenant-1", "deal-stream-1", "acct-1", "cliente@example.com", "item-1")
	require.NoError(t, err)
	require.Empty(t, portalFallback)
	require.NotNil(t, portalFile)
	_ = portalFile.Body.Close()
}
