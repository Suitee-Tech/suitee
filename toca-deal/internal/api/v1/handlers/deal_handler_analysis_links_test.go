package handlers

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	"github.com/oginoino/toca/toca-deal/internal/domain/document"
	service "github.com/oginoino/toca/toca-deal/internal/services"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type fakeHandlerDocRepo struct {
	docs map[string]*document.Document
}

func (r *fakeHandlerDocRepo) Create(_ context.Context, d *document.Document) error {
	r.docs[d.ID] = d
	return nil
}
func (r *fakeHandlerDocRepo) GetByID(_ context.Context, tenantID, id string) (*document.Document, error) {
	if d, ok := r.docs[id]; ok && d.TenantID == tenantID {
		return d, nil
	}
	return nil, nil
}
func (r *fakeHandlerDocRepo) Update(_ context.Context, d *document.Document) error {
	r.docs[d.ID] = d
	return nil
}
func (r *fakeHandlerDocRepo) Delete(_ context.Context, id, tenantID string) error {
	if d, ok := r.docs[id]; ok && d.TenantID == tenantID {
		delete(r.docs, id)
	}
	return nil
}
func (r *fakeHandlerDocRepo) ListByContract(_ context.Context, _, _ string) ([]*document.Document, error) {
	return nil, nil
}
func (r *fakeHandlerDocRepo) ListByEntity(_ context.Context, _ string, _ document.EntityType, _ string) ([]*document.Document, error) {
	return nil, nil
}
func (r *fakeHandlerDocRepo) List(_ context.Context, _ string, _ document.ListFilters) ([]*document.Document, int64, error) {
	return nil, 0, nil
}
func (r *fakeHandlerDocRepo) Search(_ context.Context, _, _ string, _, _ int64) ([]*document.Document, int64, error) {
	return nil, 0, nil
}
func (r *fakeHandlerDocRepo) DistinctTags(_ context.Context, _ string) ([]string, error) {
	return nil, nil
}

func TestDealHandler_LinkAndUnlinkPartyAnalysisEvidence(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	const itemID = "item-renda-1"
	docRepo := &fakeHandlerDocRepo{docs: map[string]*document.Document{}}
	docSvc := service.NewDocumentService(docRepo, nil)

	dealRepo := &fakeDealRepo{
		d: &deal.Deal{
			ID:       "deal-1",
			TenantID: "tenant-1",
			Status:   deal.StatusAnalysis,
			Parties: []deal.Party{
				{ID: "party-1", Name: "Amaranta Juvenil", Role: deal.PartyRoleBuyer},
			},
			Checklist: []deal.ChecklistItem{
				{
					ID:          itemID,
					Name:        "Comprovante de Renda",
					Category:    deal.CategoryFinanceiro,
					PartyID:     "party-1",
					Status:      deal.ChecklistApproved,
					FileName:    "holerite.pdf",
					StorageKey:  "tenant-1/checklist/deal-1/holerite.pdf",
					FileURL:     "/api/v1/deals/deal-1/checklist/" + itemID + "/download",
					ContentType: "application/pdf",
					FileSize:    2048,
				},
			},
		},
	}
	dealSvc := service.NewDealService(dealRepo, &fakePropertyRepo{}, &fakeLeadRepo{}, &fakeEventBus{}, nil)
	dealSvc.WithChecklistDocumentSync(docSvc)
	h := NewDealHandler(dealSvc).WithDocumentService(docSvc)

	// 1. Vincula usando checklist_item_id — garante criação idempotente do espelho e analysis_links.
	c, w := dealCtx(
		http.MethodPost,
		"/deals/deal-1/parties/party-1/due-diligence/evidence-links",
		"tenant-1",
		"broker-1",
		[]byte(`{"checklist_item_id":"item-renda-1","criterion":"income"}`),
	)
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}, {Key: "partyId", Value: "party-1"}}
	h.LinkPartyAnalysisEvidence(c)
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())

	var linkResp struct {
		Data document.Document `json:"data"`
	}
	require.NoError(t, json.Unmarshal(w.Body.Bytes(), &linkResp))
	assert.Equal(t, document.ChecklistDocumentID(itemID), linkResp.Data.ID)
	assert.Equal(t, document.EntityDeal, linkResp.Data.EntityType)
	assert.True(t, linkResp.Data.HasAnalysisLink("party-1", document.AnalysisCriterionIncome))

	// 2. Desvincula usando document_id & criterion — remove apenas o vínculo, mantendo o documento no checklist.
	docID := linkResp.Data.ID
	cDel, wDel := dealCtx(
		http.MethodDelete,
		"/deals/deal-1/parties/party-1/due-diligence/evidence-links?document_id="+docID+"&criterion=income",
		"tenant-1",
		"broker-1",
		nil,
	)
	cDel.Params = gin.Params{{Key: "id", Value: "deal-1"}, {Key: "partyId", Value: "party-1"}}
	h.UnlinkPartyAnalysisEvidence(cDel)
	require.Equal(t, http.StatusOK, wDel.Code, wDel.Body.String())

	persisted := docRepo.docs[docID]
	require.NotNil(t, persisted, "documento espelho do checklist deve ser preservado ao desvincular")
	assert.False(t, persisted.HasAnalysisLink("party-1", document.AnalysisCriterionIncome))
}
