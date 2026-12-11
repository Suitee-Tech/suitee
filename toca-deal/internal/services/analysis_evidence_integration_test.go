package services_test

import (
	"context"
	"testing"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	"github.com/oginoino/toca/toca-deal/internal/domain/document"
	service "github.com/oginoino/toca/toca-deal/internal/services"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestExtractionFieldCatalog_ContextualAnalysisFields(t *testing.T) {
	incomeDoc := &document.Document{
		Name:     "Comprovante de Renda ou Declaração de IR — Holerite.pdf",
		Category: document.CategoryComprovante,
		Tags:     []string{"esteira", "cliente", "comprovante"},
	}
	incomeFields := service.ExtractionFieldCatalog(deal.PartyKindPerson, incomeDoc)
	hasIncome := false
	for _, f := range incomeFields {
		if f.Name == "monthly_income" && f.Target == "party.due_diligence.monthly_income" {
			hasIncome = true
		}
	}
	assert.True(t, hasIncome, "documento de renda deve incluir monthly_income no catálogo")

	residenceDoc := &document.Document{
		Name:     "Comprovante de Residência — Conta de Luz.pdf",
		Category: document.CategoryComprovante,
	}
	resFields := service.ExtractionFieldCatalog(deal.PartyKindPerson, residenceDoc)
	for _, f := range resFields {
		assert.NotEqual(t, "monthly_income", f.Name, "comprovante de residência não deve extrair renda")
		assert.NotEqual(t, "cnd_status", f.Name)
		assert.NotEqual(t, "score_serasa", f.Name)
	}

	cndDoc := &document.Document{
		Name:     "Certidões Negativas (Federal, Estadual, Municipal) — cnd.pdf",
		Category: document.CategoryFiscal,
	}
	cndFields := service.ExtractionFieldCatalog(deal.PartyKindCompany, cndDoc)
	hasCND := false
	for _, f := range cndFields {
		if f.Name == "cnd_status" && f.Target == "party.due_diligence.cnd_status" {
			hasCND = true
		}
		assert.NotEqual(t, "monthly_income", f.Name, "PJ não inclui monthly_income")
	}
	assert.True(t, hasCND, "CND deve incluir cnd_status")

	scoreDoc := &document.Document{
		Name:     "Consulta Serasa — Score.pdf",
		Category: document.CategoryComprovante,
	}
	scoreFields := service.ExtractionFieldCatalog(deal.PartyKindPerson, scoreDoc)
	hasScore := false
	for _, f := range scoreFields {
		if f.Name == "score_serasa" && f.Target == "party.due_diligence.score_serasa" {
			hasScore = true
		}
	}
	assert.True(t, hasScore, "consulta Serasa deve incluir score_serasa")
}

func TestDocumentService_LinkAndUnlinkAnalysis_PreservesChecklistDoc(t *testing.T) {
	repo := &fakeDocumentRepo{
		docs: []*document.Document{
			{
				ID:              "doc-renda-1",
				TenantID:        "tenant-1",
				Name:            "Comprovante de Renda — holerite.pdf",
				EntityID:        "deal-1",
				EntityType:      document.EntityDeal,
				PartyID:         "party-1",
				ChecklistItemID: "item-renda-1",
				Category:        document.CategoryComprovante,
			},
			{
				ID:         "doc-other-deal",
				TenantID:   "tenant-1",
				Name:       "Outro negócio.pdf",
				EntityID:   "deal-999",
				EntityType: document.EntityDeal,
			},
		},
	}
	svc := service.NewDocumentService(repo, nil)
	ctx := context.Background()

	linked, err := svc.LinkToAnalysis(ctx, "tenant-1", "doc-renda-1", "deal-1", "party-1", document.AnalysisCriterionIncome, "broker-1")
	require.NoError(t, err)
	assert.True(t, linked.HasAnalysisLink("party-1", document.AnalysisCriterionIncome))
	assert.Equal(t, document.EntityDeal, linked.EntityType, "entity_type do checklist deve permanecer intacto")

	// Idempotência: vincular duas vezes não duplica entrada em AnalysisLinks.
	linkedAgain, err := svc.LinkToAnalysis(ctx, "tenant-1", "doc-renda-1", "deal-1", "party-1", document.AnalysisCriterionIncome, "broker-1")
	require.NoError(t, err)
	assert.Len(t, linkedAgain.AnalysisLinks, 1)

	// Bloqueia documento de outro negócio.
	_, err = svc.LinkToAnalysis(ctx, "tenant-1", "doc-other-deal", "deal-1", "party-1", document.AnalysisCriterionIncome, "broker-1")
	require.Error(t, err)

	// Desvincular mantém o documento de checklist vivo sem AnalysisLinks.
	unlinked, err := svc.UnlinkFromAnalysis(ctx, "tenant-1", "doc-renda-1", "deal-1", "party-1", document.AnalysisCriterionIncome)
	require.NoError(t, err)
	assert.False(t, unlinked.HasAnalysisLink("party-1", document.AnalysisCriterionIncome))
	assert.Empty(t, unlinked.AnalysisLinks)
}

type orphanTrackingDocRepo struct {
	fakeDocumentRepo
	deletedIDs []string
}

func (r *orphanTrackingDocRepo) Delete(_ context.Context, id, tenantID string) error {
	r.deletedIDs = append(r.deletedIDs, id)
	for i, d := range r.docs {
		if d.ID == id && d.TenantID == tenantID {
			r.docs = append(r.docs[:i], r.docs[i+1:]...)
			break
		}
	}
	return nil
}

func TestDocumentService_UnlinkFromAnalysis_DeletesEmptyAnalysisOrphan(t *testing.T) {
	repo := &orphanTrackingDocRepo{
		fakeDocumentRepo: fakeDocumentRepo{
			docs: []*document.Document{
				{
					ID:              "doc-orphan-1",
					TenantID:        "tenant-1",
					Name:            "Anexo avulso.pdf",
					EntityID:        "deal-1",
					EntityType:      document.EntityAnalysis,
					Category:        document.CategoryComprovante,
					AnalysisPartyID: "party-1",
					AnalysisCriterion: document.AnalysisCriterionIncome,
					AnalysisLinks: []document.AnalysisLink{
						{PartyID: "party-1", Criterion: document.AnalysisCriterionIncome},
					},
				},
			},
		},
	}
	svc := service.NewDocumentService(repo, &fakeStorage{})
	ctx := context.Background()

	unlinked, err := svc.UnlinkFromAnalysis(ctx, "tenant-1", "doc-orphan-1", "deal-1", "party-1", document.AnalysisCriterionIncome)
	require.NoError(t, err)
	assert.Empty(t, unlinked.AnalysisLinks)
	assert.Equal(t, []string{"doc-orphan-1"}, repo.deletedIDs, "anexo exclusivo da análise deve ser removido ao ficar sem vínculos")
	assert.Empty(t, repo.docs)
}

type fakeExtractionDealRepo struct {
	deal.Repository
	d *deal.Deal
}

func (r *fakeExtractionDealRepo) GetByID(_ context.Context, _, _ string) (*deal.Deal, error) {
	return r.d, nil
}
func (r *fakeExtractionDealRepo) Update(_ context.Context, d *deal.Deal) error {
	r.d = d
	return nil
}

func TestDocumentExtractionHandler_MultiPartyFallsBackToDocumentPartyAndAppliesIncome(t *testing.T) {
	dealRepo := &fakeExtractionDealRepo{
		d: &deal.Deal{
			ID:       "deal-1",
			TenantID: "tenant-1",
			Status:   deal.StatusAnalysis,
			Parties: []deal.Party{
				{ID: "party-1", Name: "Amaranta Juvenil", Document: "68420573108", Kind: deal.PartyKindPerson},
				{ID: "party-2", Name: "Altamir Santana", Document: "11144477735", Kind: deal.PartyKindPerson},
			},
		},
	}
	deals := service.NewDealService(dealRepo, nil, nil, nil, nil)

	doc := docWithFileURL("doc-income-p2", "tenant-1", document.ExtractionPending)
	doc.Name = "Comprovante de Renda — holerite.pdf"
	doc.Category = document.CategoryComprovante
	doc.EntityType = document.EntityDeal
	doc.EntityID = "deal-1"
	doc.PartyID = "party-2"

	repo := &fakeDocumentRepo{docs: []*document.Document{doc}}
	docs := service.NewDocumentService(repo, &fakeStorage{}).WithVirusScanner(&fakeVirusScanner{clean: true})

	_, ai := newFakeAIServer(t, clients.AIExtractedDocument{
		DocumentID: "doc-income-p2",
		Status:     "completed",
		Fields: []clients.AIExtractedField{
			{Name: "monthly_income", Label: "Renda mensal (R$)", Target: "party.due_diligence.monthly_income", Value: "R$ 4.165,00", Confidence: 0.92, ValidationStatus: "valid"},
		},
		OverallConfidence: 0.92,
	})

	handler := service.NewDocumentExtractionHandler(docs, deals, ai)
	require.NoError(t, handler(context.Background(), documentUploadedEvent("doc-income-p2", "tenant-1")))

	require.Equal(t, "party-2", doc.Extraction.AppliedPartyID, "sem CPF no holerite deve usar PartyID vinculado ao checklist")
	require.NotNil(t, dealRepo.d.Parties[1].DueDiligence)
	require.NotNil(t, dealRepo.d.Parties[1].DueDiligence.MonthlyIncome)
	assert.Equal(t, 4165, *dealRepo.d.Parties[1].DueDiligence.MonthlyIncome)

	// Re-aplicação por IA não sobrescreve renda já preenchida/validada; operador (Validated) pode atualizar.
	existing := 6000
	dealRepo.d.Parties[1].DueDiligence.MonthlyIncome = &existing
	_, err := deals.ApplyExtractedFields(context.Background(), "tenant-1", "deal-1", "", "party-2", []service.ExtractedFieldApply{
		{Name: "monthly_income", Target: "party.due_diligence.monthly_income", Value: "4165", Confidence: 0.95},
	}, deal.ProvenanceAI, "doc-income-p2", "system")
	require.NoError(t, err)
	assert.Equal(t, 6000, *dealRepo.d.Parties[1].DueDiligence.MonthlyIncome, "IA automática não deve sobrescrever renda já definida")

	_, err = deals.ApplyExtractedFields(context.Background(), "tenant-1", "deal-1", "", "party-2", []service.ExtractedFieldApply{
		{Name: "monthly_income", Target: "party.due_diligence.monthly_income", Value: "7200", Confidence: 1.0},
	}, deal.ProvenanceValidated, "doc-income-p2", "broker-1")
	require.NoError(t, err)
	assert.Equal(t, 7200, *dealRepo.d.Parties[1].DueDiligence.MonthlyIncome, "validação manual deve atualizar renda")
}
