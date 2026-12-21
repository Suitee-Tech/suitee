package services

import (
	"context"
	"testing"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
)

type staticAnalysisPolicyProvider struct {
	policy clients.AnalysisPolicy
}

func (s staticAnalysisPolicyProvider) GetAnalysisPolicy(context.Context, string) (clients.AnalysisPolicy, error) {
	return s.policy, nil
}

func TestUpdateAnalysisOverrides_PropagatesToSpouseAndRecalculates(t *testing.T) {
	d := &deal.Deal{
		ID:       "deal-1",
		TenantID: "tenant-1",
		BrokerID: "broker-1",
		Type:     deal.TypeSale,
		Status:   deal.StatusAnalysis,
		Parties: []deal.Party{
			{
				ID:        "owner-1",
				Role:      deal.PartyRoleOwner,
				IsPrimary: true,
				DueDiligence: &deal.DueDiligence{
					Status: "PENDING",
					Criteria: map[string]deal.DueDiligenceCriterionReview{
						"legal_opinion": {Status: "approved"},
					},
				},
			},
			{
				ID:              "owner-spouse",
				Role:            deal.PartyRoleSpouse,
				SpouseOfPartyID: "owner-1",
				DueDiligence: &deal.DueDiligence{
					Status: "PENDING",
					Criteria: map[string]deal.DueDiligenceCriterionReview{
						"legal_opinion": {Status: "approved"},
					},
				},
			},
		},
	}

	repo := newInMemoryDealRepo(d)
	svc := &DealService{
		repo:           repo,
		analysisPolicy: staticAnalysisPolicyProvider{policy: clients.DefaultAnalysisPolicy()},
	}

	// Make owner-1 CND optional -> both owner-1 and linked spouse become APPROVED!
	updated, err := svc.UpdateAnalysisOverrides(
		context.Background(),
		"tenant-1",
		"deal-1",
		"",
		map[string]map[string]string{
			"owner-1": {"cnd": "optional"},
		},
		"user-1",
	)
	if err != nil {
		t.Fatalf("UpdateAnalysisOverrides: %v", err)
	}
	if updated.Parties[0].DueDiligence.Status != "APPROVED" {
		t.Fatalf("owner-1 status = %s, want APPROVED", updated.Parties[0].DueDiligence.Status)
	}
	if updated.Parties[1].DueDiligence.Status != "APPROVED" {
		t.Fatalf("owner-spouse should inherit owner-1 override and become APPROVED, got %s", updated.Parties[1].DueDiligence.Status)
	}
	if updated.DueDiligence == nil || updated.DueDiligence.Status != "APPROVED" {
		t.Fatalf("aggregate status = %+v, want APPROVED", updated.DueDiligence)
	}
}

func TestRemoveParty_CleansOrphanedAnalysisOverridesAndSpouseLink(t *testing.T) {
	d := &deal.Deal{
		ID:       "deal-2",
		TenantID: "tenant-1",
		BrokerID: "broker-1",
		Type:     deal.TypeSale,
		Status:   deal.StatusAnalysis,
		Parties: []deal.Party{
			{
				ID:        "owner-1",
				Role:      deal.PartyRoleOwner,
				IsPrimary: true,
				DueDiligence: &deal.DueDiligence{
					Status: "PENDING",
					Criteria: map[string]deal.DueDiligenceCriterionReview{
						"legal_opinion": {Status: "approved"},
					},
				},
			},
			{
				ID:              "owner-spouse",
				Role:            deal.PartyRoleSpouse,
				SpouseOfPartyID: "owner-1",
				DueDiligence: &deal.DueDiligence{
					Status: "PENDING",
					Criteria: map[string]deal.DueDiligenceCriterionReview{
						"legal_opinion": {Status: "approved"},
					},
				},
			},
		},
		AnalysisOverrides: map[string]map[string]string{
			"owner-1": {"cnd": "optional"},
		},
	}

	repo := newInMemoryDealRepo(d)
	svc := &DealService{
		repo:           repo,
		analysisPolicy: staticAnalysisPolicyProvider{policy: clients.DefaultAnalysisPolicy()},
	}

	updated, err := svc.RemoveParty(context.Background(), "tenant-1", "deal-2", "", "owner-1", "user-1")
	if err != nil {
		t.Fatalf("RemoveParty: %v", err)
	}
	if updated.AnalysisOverrides != nil {
		t.Fatalf("expected orphaned overrides to be removed, got %+v", updated.AnalysisOverrides)
	}
	if len(updated.Parties) != 1 || updated.Parties[0].SpouseOfPartyID != "" {
		t.Fatalf("expected spouse link to be cleared, got %+v", updated.Parties)
	}
	// Saving a new override for the remaining party must succeed without failing on the removed party_id.
	if _, err := svc.UpdateAnalysisOverrides(
		context.Background(),
		"tenant-1",
		"deal-2",
		"",
		map[string]map[string]string{"owner-spouse": {"cnd": "optional"}},
		"user-1",
	); err != nil {
		t.Fatalf("UpdateAnalysisOverrides after RemoveParty: %v", err)
	}
}

func TestUpdatePartyRole_RecalculatesDueDiligenceStatuses(t *testing.T) {
	d := &deal.Deal{
		ID:       "deal-3",
		TenantID: "tenant-1",
		BrokerID: "broker-1",
		Type:     deal.TypeSale,
		Status:   deal.StatusAnalysis,
		Parties: []deal.Party{
			{
				ID:        "p-1",
				Role:      deal.PartyRoleOwner,
				IsPrimary: true,
				DueDiligence: &deal.DueDiligence{
					Status: "PENDING",
					Criteria: map[string]deal.DueDiligenceCriterionReview{
						"legal_opinion": {Status: "approved"},
					},
				},
			},
		},
	}

	repo := newInMemoryDealRepo(d)
	svc := &DealService{
		repo:           repo,
		analysisPolicy: staticAnalysisPolicyProvider{policy: clients.DefaultAnalysisPolicy()},
	}

	// Owner in SALE requires CND (PENDING); switching to buyer makes CND optional -> APPROVED.
	updated, err := svc.UpdatePartyRole(context.Background(), "tenant-1", "deal-3", "", "p-1", deal.PartyRoleBuyer, "user-1")
	if err != nil {
		t.Fatalf("UpdatePartyRole: %v", err)
	}
	if updated.Parties[0].DueDiligence.Status != "APPROVED" {
		t.Fatalf("status after role switch = %s, want APPROVED", updated.Parties[0].DueDiligence.Status)
	}
	if updated.DueDiligence == nil || updated.DueDiligence.Status != "APPROVED" {
		t.Fatalf("aggregate status = %+v, want APPROVED", updated.DueDiligence)
	}
}
