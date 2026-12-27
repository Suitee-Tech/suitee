package services

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
)

func seedDealWithSentProposal() *deal.Deal {
	now := time.Now().UTC()
	return &deal.Deal{
		ID:        "deal-admin-1",
		TenantID:  "tenant-1",
		Type:      deal.TypeRent,
		Status:    deal.StatusProposal,
		Value:     3000,
		UpdatedAt: now,
		Parties: []deal.Party{
			{ID: "p-tenant", Role: deal.PartyRoleTenant, IsPrimary: true, Name: "Lucas"},
			{ID: "p-owner", Role: deal.PartyRoleOwner, IsPrimary: true, Name: "Roberto"},
		},
		Proposals: []deal.Proposal{
			{ID: "prop-1", Value: 3200, Status: deal.ProposalStatusSent, CreatedAt: now},
		},
	}
}

func TestAcceptProposalAdmin_SinglePartyThenUnanimous(t *testing.T) {
	d := seedDealWithSentProposal()
	svc := testService(d)

	updated, err := svc.AcceptProposalAdmin(context.Background(), "tenant-1", d.ID, "prop-1", "p-tenant", "aprovado por WhatsApp", "admin-1", "admin@example.com")
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	prop := updated.Proposals[0]
	if prop.Status != deal.ProposalStatusSent {
		t.Fatalf("esperava SENT após 1 parte, obteve %s", prop.Status)
	}
	if len(prop.AcceptedBy) != 1 || prop.AcceptedBy[0].Source != "admin_override" || prop.AcceptedBy[0].AcceptedByActor != "admin-1" {
		t.Fatalf("accepted_by inesperado: %+v", prop.AcceptedBy)
	}

	updated, err = svc.AcceptProposalAdmin(context.Background(), "tenant-1", d.ID, "prop-1", "p-owner", "", "admin-1", "admin@example.com")
	if err != nil {
		t.Fatalf("erro inesperado na 2ª parte: %v", err)
	}
	prop = updated.Proposals[0]
	if prop.Status != deal.ProposalStatusAccepted {
		t.Fatalf("esperava ACCEPTED após todas as partes, obteve %s", prop.Status)
	}
	if updated.Value != 3200 {
		t.Fatalf("esperava Deal.Value atualizado para 3200, obteve %v", updated.Value)
	}
}

func TestAcceptProposalAdmin_AllPendingAtOnce(t *testing.T) {
	d := seedDealWithSentProposal()
	svc := testService(d)

	updated, err := svc.AcceptProposalAdmin(context.Background(), "tenant-1", d.ID, "prop-1", "", "acordo presencial", "admin-1", "admin@example.com")
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	prop := updated.Proposals[0]
	if prop.Status != deal.ProposalStatusAccepted {
		t.Fatalf("esperava ACCEPTED, obteve %s", prop.Status)
	}
	if len(prop.AcceptedBy) != 2 {
		t.Fatalf("esperava 2 aceites, obteve %d", len(prop.AcceptedBy))
	}
}

func TestAcceptProposalAdmin_RejectsNonActionableStatus(t *testing.T) {
	d := seedDealWithSentProposal()
	d.Proposals[0].Status = deal.ProposalStatusAccepted
	svc := testService(d)

	_, err := svc.AcceptProposalAdmin(context.Background(), "tenant-1", d.ID, "prop-1", "", "", "admin-1", "admin@example.com")
	if !errors.Is(err, ErrInvalidProposalState) {
		t.Fatalf("esperava ErrInvalidProposalState, obteve %v", err)
	}
}

func TestAcceptProposalAdmin_PartyNotFound(t *testing.T) {
	d := seedDealWithSentProposal()
	svc := testService(d)

	_, err := svc.AcceptProposalAdmin(context.Background(), "tenant-1", d.ID, "prop-1", "unknown-party", "", "admin-1", "admin@example.com")
	if err == nil || err.Error() != "party not found" {
		t.Fatalf("esperava party not found, obteve %v", err)
	}
}
