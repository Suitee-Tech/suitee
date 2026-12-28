package services

import (
	"context"
	"testing"

	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	"github.com/stretchr/testify/require"
)

func TestAssignPortalAccount_IgnoresEmptyEmail(t *testing.T) {
	d := &deal.Deal{
		Parties: []deal.Party{
			{ID: "p-1", Email: "", AccountID: "acct-1"},
			{ID: "p-2", Email: "   ", AccountID: ""},
		},
		Signers: []deal.Signer{
			{ID: "s-1", Email: "", AccountID: ""},
		},
	}
	require.False(t, assignPortalAccount(d, "", "acct-1"))
	require.False(t, assignPortalAccount(d, "   ", "acct-1"))
	require.Empty(t, d.Parties[1].AccountID)
	require.Empty(t, d.Signers[0].AccountID)
}

func TestPortalProposals_CounterOfferUsesCounterValueAndClearsAcceptedBy(t *testing.T) {
	counter := 4200.0
	stored := &deal.Deal{
		ID:       "deal-prop-1",
		TenantID: "tenant-1",
		Type:     deal.TypeRent,
		Status:   deal.StatusProposal,
		Value:    3500,
		Parties: []deal.Party{
			{ID: "p-tenant", AccountID: "acct-tenant", Email: "inq@example.com", Role: deal.PartyRoleTenant, IsPrimary: true},
			{ID: "p-owner", AccountID: "acct-owner", Email: "dono@example.com", Role: deal.PartyRoleOwner, IsPrimary: true},
		},
		Proposals: []deal.Proposal{
			{
				ID:     "prop-1",
				Value:  3500,
				Status: deal.ProposalStatusSent,
				AcceptedBy: []deal.ProposalAcceptance{
					{PartyID: "p-tenant", Role: deal.PartyRoleTenant},
				},
			},
		},
	}
	mem := newInMemoryDealRepo(stored)
	portalRepo := &portalTestRepo{inMemoryDealRepo: mem, portalDeals: []*deal.Deal{stored}}
	svc := NewDealService(mem, nil, nil, nil, nil)
	svc.WithPortalRepository(portalRepo)

	_, err := svc.RejectMyDealProposal(context.Background(), "acct-owner", "dono@example.com", "deal-prop-1", "prop-1", "contra", &counter)
	require.NoError(t, err)
	require.Equal(t, deal.ProposalStatusCounter, stored.Proposals[0].Status)
	require.Empty(t, stored.Proposals[0].AcceptedBy, "counter-offer must clear prior acceptances")

	// Both parties accept the counter-offer -> deal value must become 4200 (not 3500).
	_, err = svc.AcceptMyDealProposal(context.Background(), "acct-tenant", "inq@example.com", "deal-prop-1", "prop-1")
	require.NoError(t, err)
	require.Equal(t, deal.ProposalStatusCounter, stored.Proposals[0].Status)
	require.Equal(t, 3500.0, stored.Value)

	updated, err := svc.AcceptMyDealProposal(context.Background(), "acct-owner", "dono@example.com", "deal-prop-1", "prop-1")
	require.NoError(t, err)
	require.Equal(t, deal.ProposalStatusAccepted, updated.Proposals[0].Status)
	require.Equal(t, 4200.0, updated.Value)
}

func TestUploadMyChecklistItem_RejectsNilContent(t *testing.T) {
	stored := &deal.Deal{
		ID:       "deal-up-1",
		TenantID: "tenant-1",
		Parties: []deal.Party{
			{ID: "p-tenant", AccountID: "acct-tenant", Email: "inq@example.com", Role: deal.PartyRoleTenant, IsPrimary: true},
		},
		Checklist: []deal.ChecklistItem{
			{ID: "item-1", PartyID: "p-tenant", Name: "RG", Status: deal.ChecklistPending},
		},
	}
	mem := newInMemoryDealRepo(stored)
	portalRepo := &portalTestRepo{inMemoryDealRepo: mem, portalDeals: []*deal.Deal{stored}}
	svc := NewDealService(mem, nil, nil, nil, nil)
	svc.WithPortalRepository(portalRepo)

	_, err := svc.UploadMyChecklistItem(context.Background(), "acct-tenant", "inq@example.com", "Inq", "deal-up-1", "item-1", "rg.pdf", "application/pdf", 10, nil)
	require.ErrorIs(t, err, ErrInvalidUploadMetadata)
	require.Equal(t, deal.ChecklistPending, stored.Checklist[0].Status)
}

func TestGetMyDealMaintenanceAttachmentUploadURL_ValidatesMetadata(t *testing.T) {
	stored := &deal.Deal{
		ID:       "deal-m-1",
		TenantID: "tenant-1",
		Parties: []deal.Party{
			{ID: "p-tenant", AccountID: "acct-tenant", Email: "inq@example.com", Role: deal.PartyRoleTenant, IsPrimary: true},
		},
	}
	mem := newInMemoryDealRepo(stored)
	portalRepo := &portalTestRepo{inMemoryDealRepo: mem, portalDeals: []*deal.Deal{stored}}
	st := &downloadableStorage{}
	svc := NewDealService(mem, nil, nil, nil, st)
	svc.WithPortalRepository(portalRepo)

	_, err := svc.GetMyDealMaintenanceAttachmentUploadURL(context.Background(), "acct-tenant", "inq@example.com", "deal-m-1", "payload.exe", "application/x-msdownload", 1024)
	require.ErrorIs(t, err, ErrInvalidUploadMetadata)
}
