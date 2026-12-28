package handlers

import (
	"testing"
	"time"

	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	"github.com/stretchr/testify/require"
)

func TestDealForPortalCaller_MasksCounterpartyAndStripsInternals(t *testing.T) {
	now := time.Now()
	score := 720
	income := 15000
	d := &deal.Deal{
		ID:                   "deal-1",
		TenantID:             "tenant-1",
		Type:                 deal.TypeRent,
		Status:               deal.StatusProposal,
		OwnerID:              "lead-owner",
		CustomerID:           "lead-tenant",
		Commission:           3500,
		IdempotencyKey:       "idem-1",
		BrokerParticipations: []deal.BrokerParticipation{{BrokerID: "b-1", Percentage: 100}},
		AnalysisOverrides:    map[string]map[string]string{"owner": {"status": "OVERRIDE"}},
		Documents:            []deal.Document{{ID: "doc-internal", URL: "https://internal"}},
		DueDiligence: &deal.DueDiligence{
			Status:        "APPROVED",
			ScoreSerasa:   &score,
			CNDStatus:     "CLEAN",
			LegalOpinion:  "Internal memo",
			MonthlyIncome: &income,
			UpdatedAt:     now,
		},
		History: []deal.History{{ID: "h-1", DealID: "deal-1", Status: deal.StatusProposal, Timestamp: now, UserID: "op-1", Notes: "internal note"}},
		Proposals: []deal.Proposal{
			{ID: "p-draft", Status: deal.ProposalStatusDraft, Value: 9999},
			{
				ID:        "p-sent",
				Status:    deal.ProposalStatusSent,
				Value:     3500,
				CreatedBy: "op-1",
				FollowUps: 2,
				AcceptedBy: []deal.ProposalAcceptance{
					{PartyID: "party-tenant", Role: deal.PartyRoleTenant, AcceptedAt: now, Source: "admin_override", AcceptedByActor: "op-1"},
				},
			},
		},
		Parties: []deal.Party{
			{
				ID:              "party-tenant",
				LeadID:          "lead-tenant",
				AccountID:       "acct-tenant",
				Name:            "Inquilino",
				Email:           "inq@example.com",
				Phone:           "11999999999",
				Document:        "12345678900",
				Role:            deal.PartyRoleTenant,
				IsPrimary:       true,
				FieldProvenance: map[string]deal.FieldProvenance{"name": {Source: "ocr"}},
				DueDiligence:    &deal.DueDiligence{Status: "APPROVED", ScoreSerasa: &score, LegalOpinion: "secret"},
			},
			{
				ID:           "party-owner",
				LeadID:       "lead-owner",
				AccountID:    "acct-owner",
				Name:         "Proprietário",
				Email:        "owner@example.com",
				Phone:        "11888888888",
				Document:     "98765432100",
				BirthDate:    "1980-01-01",
				CustomFields: map[string]string{"bank": "001"},
				Role:         deal.PartyRoleOwner,
				IsPrimary:    true,
				SharePct:     100,
				SignatureURL: "https://sign/owner",
				DueDiligence: &deal.DueDiligence{Status: "APPROVED", LegalOpinion: "owner secret"},
			},
		},
		Signers: []deal.Signer{
			{ID: "party-tenant", Name: "Inquilino", Email: "inq@example.com", AccountID: "acct-tenant", Role: deal.SignatoryRoleLocatario, SignatureURL: "https://sign/me", SignedIP: "1.2.3.4", AuthEvidenceURL: "https://ev/me", WidgetEventLogURL: "https://log/me", CertificateSerial: "ABC"},
			{ID: "party-owner", Name: "Proprietário", Email: "owner@example.com", AccountID: "acct-owner", Role: deal.SignatoryRoleLocador, SignatureURL: "https://sign/owner", SignedIP: "5.6.7.8", AuthEvidenceURL: "https://ev/owner"},
		},
		Checklist: []deal.ChecklistItem{
			{ID: "item-shared", Name: "Termo", StorageKey: "tenant-1/checklist/deal-1/shared.pdf"},
			{ID: "item-mine", PartyID: "party-tenant", Name: "Meu RG", StorageKey: "tenant-1/checklist/deal-1/mine.pdf"},
			{ID: "item-owner", PartyID: "party-owner", Name: "RG Dono", StorageKey: "tenant-1/checklist/deal-1/owner.pdf"},
		},
		Favorites: []deal.Favorite{
			{PropertyID: "prop-mine", AccountID: "acct-tenant"},
			{PropertyID: "prop-other", AccountID: "acct-other"},
		},
	}

	got := dealForPortalCaller(d, &d.Parties[0], "acct-tenant", "inq@example.com")
	require.NotNil(t, got)
	require.Zero(t, got.Commission)
	require.Empty(t, got.BrokerParticipations)
	require.Empty(t, got.AnalysisOverrides)
	require.Empty(t, got.Documents)
	require.Empty(t, got.IdempotencyKey)
	require.Empty(t, got.OwnerID)
	require.Empty(t, got.CustomerID)
	require.Equal(t, "lead-tenant", got.LeadID)
	require.Equal(t, "APPROVED", got.DueDiligence.Status)
	require.Nil(t, got.DueDiligence.ScoreSerasa)
	require.Empty(t, got.DueDiligence.LegalOpinion)
	require.Nil(t, got.DueDiligence.MonthlyIncome)

	require.Len(t, got.History, 1)
	require.Empty(t, got.History[0].UserID)
	require.Empty(t, got.History[0].Notes)

	require.Len(t, got.Proposals, 1)
	require.Equal(t, "p-sent", got.Proposals[0].ID)
	require.Empty(t, got.Proposals[0].CreatedBy)
	require.Zero(t, got.Proposals[0].FollowUps)
	require.Empty(t, got.Proposals[0].AcceptedBy[0].AcceptedByActor)
	require.Empty(t, got.Proposals[0].AcceptedBy[0].Source)

	require.Len(t, got.Parties, 2)
	require.Equal(t, "12345678900", got.Parties[0].Document)
	require.Nil(t, got.Parties[0].FieldProvenance)
	require.Empty(t, got.Parties[0].DueDiligence.LegalOpinion)
	require.Equal(t, "Proprietário", got.Parties[1].Name)
	require.Empty(t, got.Parties[1].Document)
	require.Empty(t, got.Parties[1].Email)
	require.Empty(t, got.Parties[1].Phone)
	require.Empty(t, got.Parties[1].BirthDate)
	require.Empty(t, got.Parties[1].CustomFields)
	require.Empty(t, got.Parties[1].AccountID)
	require.Empty(t, got.Parties[1].LeadID)
	require.Zero(t, got.Parties[1].SharePct)
	require.Empty(t, got.Parties[1].SignatureURL)
	require.Nil(t, got.Parties[1].DueDiligence)

	require.Len(t, got.Signers, 2)
	require.Equal(t, "inq@example.com", got.Signers[0].Email)
	require.Empty(t, got.Signers[0].SignedIP)
	require.Empty(t, got.Signers[0].AuthEvidenceURL)
	require.Empty(t, got.Signers[0].WidgetEventLogURL)
	require.Empty(t, got.Signers[0].CertificateSerial)
	require.Empty(t, got.Signers[1].Email)
	require.Empty(t, got.Signers[1].AccountID)
	require.Empty(t, got.Signers[1].SignatureURL)
	require.Empty(t, got.Signers[1].SignedIP)

	require.Len(t, got.Checklist, 2)
	require.Equal(t, "item-shared", got.Checklist[0].ID)
	require.Empty(t, got.Checklist[0].StorageKey)
	require.Equal(t, "item-mine", got.Checklist[1].ID)
	require.Empty(t, got.Checklist[1].StorageKey)

	require.Len(t, got.Favorites, 1)
	require.Equal(t, "prop-mine", got.Favorites[0].PropertyID)
}

func TestDealForPortalCaller_NilPartyStripsAllSensitiveFields(t *testing.T) {
	d := &deal.Deal{
		ID:         "deal-1",
		Commission: 1000,
		Parties:    []deal.Party{{ID: "p-1", Document: "123"}},
		Checklist:  []deal.ChecklistItem{{ID: "c-1", StorageKey: "k"}},
		Proposals:  []deal.Proposal{{ID: "pr-1", Status: deal.ProposalStatusSent}},
		History:    []deal.History{{ID: "h-1", Notes: "secret"}},
		Signers:    []deal.Signer{{ID: "s-1", Email: "a@b.com"}},
		Favorites:  []deal.Favorite{{PropertyID: "prop-1", AccountID: "a"}},
	}
	got := dealForPortalCaller(d, nil, "unknown", "")
	require.Zero(t, got.Commission)
	require.Nil(t, got.Parties)
	require.Nil(t, got.Checklist)
	require.Nil(t, got.Proposals)
	require.Nil(t, got.History)
	require.Nil(t, got.Signers)
	require.Nil(t, got.Favorites)
}
