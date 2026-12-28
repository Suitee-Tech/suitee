package services

import (
	"context"
	"testing"

	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	"github.com/stretchr/testify/require"
)

func TestDownloadPortalChecklistItem_RejectsOtherPartyItem(t *testing.T) {
	stored := &deal.Deal{
		ID:       "deal-idor-1",
		TenantID: "tenant-1",
		Parties: []deal.Party{
			{ID: "party-tenant", AccountID: "acct-tenant", Email: "inq@example.com", Role: deal.PartyRoleTenant, IsPrimary: true},
			{ID: "party-owner", AccountID: "acct-owner", Email: "dono@example.com", Role: deal.PartyRoleOwner, IsPrimary: true},
		},
		Checklist: []deal.ChecklistItem{
			{
				ID:          "item-owner-rg",
				PartyID:     "party-owner",
				Name:        "RG do Proprietário",
				Status:      deal.ChecklistUploaded,
				StorageKey:  "tenant-1/checklist/deal-idor-1/owner-rg.pdf",
				FileName:    "owner-rg.pdf",
				ContentType: "application/pdf",
			},
		},
	}
	mem := newInMemoryDealRepo(stored)
	portalRepo := &portalTestRepo{inMemoryDealRepo: mem, portalDeals: []*deal.Deal{stored}}
	st := &downloadableStorage{
		objects: map[string][]byte{
			"toca-documents/tenant-1/checklist/deal-idor-1/owner-rg.pdf": []byte("%PDF-secret"),
		},
	}
	svc := NewDealService(mem, nil, nil, nil, st)
	svc.WithPortalRepository(portalRepo)

	_, _, err := svc.DownloadPortalChecklistItem(context.Background(), "tenant-1", "deal-idor-1", "acct-tenant", "inq@example.com", "item-owner-rg")
	require.ErrorIs(t, err, ErrPortalAccessDenied)

	file, _, err := svc.DownloadPortalChecklistItem(context.Background(), "tenant-1", "deal-idor-1", "acct-owner", "dono@example.com", "item-owner-rg")
	require.NoError(t, err)
	require.NotNil(t, file)
	_ = file.Body.Close()
}

func TestValidateAndPresignAttachmentKeys_BlocksCrossTenantAndTraversal(t *testing.T) {
	require.NoError(t, validatePortalAttachmentKeys("tenant-1", "maintenance", "deal-1", []string{
		"tenant-1/maintenance/deal-1/photo.png",
	}))
	require.ErrorIs(t, validatePortalAttachmentKeys("tenant-1", "maintenance", "deal-1", []string{
		"tenant-2/maintenance/deal-1/photo.png",
	}), ErrPortalAccessDenied)
	require.ErrorIs(t, validatePortalAttachmentKeys("tenant-1", "tickets", "t-1", []string{
		"tenant-1/tickets/t-1/../t-2/secret.pdf",
	}), ErrPortalAccessDenied)
	require.ErrorIs(t, validatePortalAttachmentKeys("tenant-1", "tickets", "t-1", []string{
		"other/tenant-1/tickets/t-1/secret.pdf",
	}), ErrPortalAccessDenied)

	st := &downloadableStorage{}
	svc := NewDealService(nil, nil, nil, nil, st)
	urls, err := svc.presignAttachmentKeys(context.Background(), "toca-documents", "tenant-1", "maintenance/deal-1/", []string{
		"tenant-2/checklist/deal-99/rg.pdf",
		"tenant-1/maintenance/deal-1/../deal-2/rg.pdf",
		"tenant-1/maintenance/deal-1/ok.png",
	})
	require.NoError(t, err)
	require.Equal(t, []string{"https://storage.example/get"}, urls)
}
