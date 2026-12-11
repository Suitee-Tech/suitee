package services

import (
	"context"
	"testing"
	"time"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type siblingAwareDealRepo struct {
	*inMemoryDealRepo
}

func (r *siblingAwareDealRepo) FindByPartyLeadID(_ context.Context, leadID string) ([]*deal.Deal, error) {
	var out []*deal.Deal
	for _, d := range r.deals {
		for _, p := range d.Parties {
			if p.LeadID == leadID {
				out = append(out, d)
				break
			}
		}
	}
	return out, nil
}

func TestUpdateMyChecklistPartyFields_DoesNotMarkPreexistingPhoneAsClient(t *testing.T) {
	now := time.Now().Add(-time.Hour)
	seed := &deal.Deal{
		ID:       "deal-portal-1",
		TenantID: "tenant-1",
		Status:   deal.StatusNegotiation,
		Type:     deal.TypeSale,
		Parties: []deal.Party{
			{
				ID:        "party-buyer",
				AccountID: "acc-amaranta",
				Name:      "Amaranta Juvenil",
				Email:     "amaranta@gmail.com",
				Phone:     "(11) 92838-4433",
				Role:      deal.PartyRoleBuyer,
				IsPrimary: true,
				FieldProvenance: map[string]deal.FieldProvenance{
					"name":  {Source: deal.ProvenanceManual, UpdatedAt: now},
					"phone": {Source: deal.ProvenanceManual, UpdatedAt: now},
				},
			},
		},
		Checklist: []deal.ChecklistItem{
			{
				ID:          "item-cpf",
				PartyID:     "party-buyer",
				Name:        "CPF",
				RequestMode: deal.RequestModeForm,
				Status:      deal.ChecklistPending,
				RequestedFields: []deal.ChecklistRequestedField{
					{Key: "cpf", Label: "CPF", Required: true},
				},
			},
			{
				ID:          "item-phone",
				PartyID:     "party-buyer",
				Name:        "Confirmar dados",
				RequestMode: deal.RequestModeForm,
				Status:      deal.ChecklistPending,
				RequestedFields: []deal.ChecklistRequestedField{
					{Key: "phone", Label: "Telefone", Required: true},
					{Key: "birth_date", Label: "Data de nascimento", Required: false},
				},
			},
			{
				ID:          "item-upload-with-fields",
				PartyID:     "party-buyer",
				Name:        "Comprovante de Residência",
				RequestMode: deal.RequestModeUpload,
				Status:      deal.ChecklistPending,
				RequestedFields: []deal.ChecklistRequestedField{
					{Key: "cep", Label: "CEP", Required: true},
				},
			},
		},
	}

	memRepo := newInMemoryDealRepo(seed)
	repo := &portalTestRepo{
		inMemoryDealRepo: memRepo,
		portalDeals:      []*deal.Deal{seed},
	}
	svc := NewDealService(memRepo, nil, nil, nil, nil)
	svc.WithPortalRepository(repo)

	// Caso 1: Formulário que pede apenas CPF, mesmo que cliente antigo envie phone junto sem mudar.
	updated, err := svc.UpdateMyChecklistPartyFields(
		context.Background(),
		"acc-amaranta",
		"amaranta@gmail.com",
		seed.ID,
		"item-cpf",
		"Amaranta Juvenil",
		"684.205.731-08",
		"",
		"11928384433", // mesmo telefone em outro formato, não pedido no item
		nil,
	)
	require.NoError(t, err)
	party := updated.Parties[0]
	assert.Equal(t, deal.ProvenanceClient, party.FieldProvenance["document"].Source, "CPF preenchido pelo cliente no Portal deve ser client")
	assert.Equal(t, deal.ProvenanceManual, party.FieldProvenance["phone"].Source, "telefone cadastrado no painel não pode virar client quando apenas CPF foi pedido")
	assert.Equal(t, deal.ProvenanceManual, party.FieldProvenance["name"].Source)

	// Caso 2: Item pede telefone + nascimento, telefone vem igual (só mudou máscara/código país), nascimento é novo.
	updated, err = svc.UpdateMyChecklistPartyFields(
		context.Background(),
		"acc-amaranta",
		"amaranta@gmail.com",
		seed.ID,
		"item-phone",
		"",
		"",
		"2024-05-12",
		"+55 (11) 92838-4433",
		nil,
	)
	require.NoError(t, err)
	party = updated.Parties[0]
	assert.Equal(t, deal.ProvenanceManual, party.FieldProvenance["phone"].Source, "telefone já cadastrado e não alterado no portal mantém origem manual")
	assert.Equal(t, deal.ProvenanceClient, party.FieldProvenance["birth_date"].Source)

	// Caso 3: Cliente altera de fato o telefone no Portal → agora sim vira ProvenanceClient.
	repo.portalDeals[0].Checklist[1].Status = deal.ChecklistPending
	updated, err = svc.UpdateMyChecklistPartyFields(
		context.Background(),
		"acc-amaranta",
		"amaranta@gmail.com",
		seed.ID,
		"item-phone",
		"",
		"",
		"",
		"(11) 98888-7777",
		nil,
	)
	require.NoError(t, err)
	party = updated.Parties[0]
	assert.Equal(t, "(11) 98888-7777", party.Phone)
	assert.Equal(t, deal.ProvenanceClient, party.FieldProvenance["phone"].Source)

	// Caso 4: Item de upload com requested_fields preenche campo customizado no Portal → também marca ProvenanceClient.
	updated, err = svc.UpdateMyChecklistPartyFields(
		context.Background(),
		"acc-amaranta",
		"amaranta@gmail.com",
		seed.ID,
		"item-upload-with-fields",
		"",
		"",
		"",
		"",
		map[string]string{"cep": "01310-100"},
	)
	require.NoError(t, err)
	assert.Equal(t, deal.ProvenanceClient, updated.Parties[0].FieldProvenance["cep"].Source)
}

func TestInitialProvenance_WebsiteLeadAndPanelManualAndHydration(t *testing.T) {
	memRepo := newInMemoryDealRepo()
	hydrator := &fakeLeadHydrator{
		byID: map[string]*clients.LeadDTO{
			"lead-site-hydrated": {
				ID:     "lead-site-hydrated",
				Name:   "Carla Site",
				Email:  "carla@site.test",
				Phone:  "(11) 97777-6666",
				Source: "WEBSITE",
			},
		},
	}
	svc := NewDealService(memRepo, nil, nil, nil, nil).WithLeadHydrator(hydrator)

	// CreateWithParties com cliente vindo do site da imobiliária + proprietário cadastrado no painel
	d, err := svc.CreateWithParties(
		context.Background(),
		deal.TypeSale,
		"prop-1", "owner-1", "buyer-1", "broker-1", "buyer-1",
		500000, "tenant-1",
		[]deal.Party{
			{
				LeadID:    "buyer-1",
				Name:      "Comprador Site",
				Email:     "buyer@site.test",
				Phone:     "11912345678",
				Role:      deal.PartyRoleBuyer,
				IsPrimary: true,
			},
			{
				LeadID:    "owner-1",
				Name:      "Proprietário Painel",
				Email:     "owner@panel.test",
				Phone:     "11999998888",
				Role:      deal.PartyRoleOwner,
				IsPrimary: true,
			},
			{
				LeadID: "lead-site-hydrated",
				Role:   deal.PartyRoleBuyer,
			},
		},
		PartyProfileHints{},
		false,
		WithPartyLeadOrigins([]PartyCreationOrigin{
			{LeadSource: "WEBSITE"},
			{LeadSource: "MANUAL"},
		}),
	)
	require.NoError(t, err)
	require.Len(t, d.Parties, 3)

	assert.Equal(t, deal.ProvenanceWebsite, d.Parties[0].FieldProvenance["name"].Source)
	assert.Equal(t, deal.ProvenanceWebsite, d.Parties[0].FieldProvenance["phone"].Source)

	assert.Equal(t, deal.ProvenanceManual, d.Parties[1].FieldProvenance["name"].Source)
	assert.Equal(t, deal.ProvenanceManual, d.Parties[1].FieldProvenance["phone"].Source)

	assert.Equal(t, deal.ProvenanceWebsite, d.Parties[2].FieldProvenance["name"].Source)
	assert.Equal(t, deal.ProvenanceWebsite, d.Parties[2].FieldProvenance["phone"].Source)

	// AddPartyWithOrigin: lead do site com CPF digitado manualmente pelo operador no diálogo
	added, err := svc.AddPartyWithOrigin(
		context.Background(),
		"tenant-1",
		d.ID,
		"",
		deal.Party{
			LeadID:   "lead-fiador-site",
			Name:     "Fiador Site",
			Email:    "fiador@site.test",
			Phone:    "(11) 94444-3333",
			Document: "111.444.777-35",
			Role:     deal.PartyRoleGuarantor,
		},
		PartyCreationOrigin{
			LeadSource:   "WEBSITE",
			ManualFields: []string{"document"},
		},
		"broker-1",
	)
	require.NoError(t, err)
	guarantor := added.Parties[len(added.Parties)-1]
	assert.Equal(t, deal.ProvenanceWebsite, guarantor.FieldProvenance["name"].Source)
	assert.Equal(t, deal.ProvenanceWebsite, guarantor.FieldProvenance["phone"].Source)
	assert.Equal(t, deal.ProvenanceManual, guarantor.FieldProvenance["document"].Source)
}

func TestUpdateParty_PreservesProvenanceOnFormatOnlyChangesAndPropagatesToSiblings(t *testing.T) {
	now := time.Now().Add(-time.Hour)
	d1 := &deal.Deal{
		ID:       "deal-1",
		TenantID: "tenant-1",
		Status:   deal.StatusNegotiation,
		Type:     deal.TypeRent,
		Parties: []deal.Party{
			{
				ID:        "p1",
				LeadID:    "lead-shared",
				Name:      "Bruno Silva",
				Email:     "bruno@test.com",
				Phone:     "11928384433",
				Document:  "68420573108",
				BirthDate: "1990-05-10",
				Role:      deal.PartyRoleTenant,
				IsPrimary: true,
				FieldProvenance: map[string]deal.FieldProvenance{
					"phone":      {Source: deal.ProvenanceWebsite, UpdatedAt: now},
					"document":   {Source: deal.ProvenanceValidated, ValidatedBy: "broker-1", ValidatedAt: &now, UpdatedAt: now},
					"birth_date": {Source: deal.ProvenanceAI, Confidence: 0.92, UpdatedAt: now},
				},
			},
		},
	}
	d2 := &deal.Deal{
		ID:       "deal-2",
		TenantID: "tenant-1",
		Status:   deal.StatusProposal,
		Type:     deal.TypeSale,
		Parties: []deal.Party{
			{
				ID:        "p2",
				LeadID:    "lead-shared",
				Name:      "Bruno Silva",
				Email:     "bruno@test.com",
				Phone:     "11928384433",
				Role:      deal.PartyRoleBuyer,
				IsPrimary: true,
			},
		},
	}

	memRepo := newInMemoryDealRepo(d1, d2)
	repo := &siblingAwareDealRepo{inMemoryDealRepo: memRepo}
	svc := NewDealService(repo, nil, nil, nil, nil)

	// Reenviar telefone/CPF apenas com máscara diferente + limpar birth_date + editar email
	newEmail := "bruno.novo@test.com"
	formattedPhone := "(11) 92838-4433"
	formattedDoc := "684.205.731-08"
	emptyBirth := ""
	updated, err := svc.UpdateParty(
		context.Background(),
		"tenant-1",
		"deal-1",
		"",
		"p1",
		nil, nil, nil, nil,
		&PartyIdentityPatch{
			Email:     &newEmail,
			Phone:     &formattedPhone,
			Document:  &formattedDoc,
			BirthDate: &emptyBirth,
		},
		"broker-2",
	)
	require.NoError(t, err)

	p1 := updated.Parties[0]
	assert.Equal(t, deal.ProvenanceManual, p1.FieldProvenance["email"].Source)
	assert.Equal(t, deal.ProvenanceWebsite, p1.FieldProvenance["phone"].Source, "máscara diferente no telefone não pode sobrescrever proveniência do site")
	assert.Equal(t, deal.ProvenanceValidated, p1.FieldProvenance["document"].Source, "máscara diferente no CPF não pode rebaixar validated")
	_, hasBirth := p1.FieldProvenance["birth_date"]
	assert.False(t, hasBirth, "limpar campo deve remover a proveniência órfã")

	// Irmão deve receber tanto novo email/documento formatado quanto as proveniências correspondentes
	sibling := memRepo.deals["deal-2"].Parties[0]
	assert.Equal(t, "bruno.novo@test.com", sibling.Email)
	assert.Equal(t, deal.ProvenanceManual, sibling.FieldProvenance["email"].Source)
	assert.Equal(t, formattedDoc, sibling.Document)
	assert.Equal(t, deal.ProvenanceValidated, sibling.FieldProvenance["document"].Source)
}

func TestApplyExtractedFields_AIRespectsHumanAndValidatedFields(t *testing.T) {
	now := time.Now().Add(-time.Hour)
	seed := &deal.Deal{
		ID:       "deal-ai-1",
		TenantID: "tenant-1",
		Status:   deal.StatusAnalysis,
		Type:     deal.TypeSale,
		Parties: []deal.Party{
			{
				ID:        "party-1",
				Name:      "Amaranta Juvenil",
				Email:     "amaranta@gmail.com",
				Phone:     "(11) 92838-4433",
				Role:      deal.PartyRoleBuyer,
				IsPrimary: true,
				FieldProvenance: map[string]deal.FieldProvenance{
					"name":  {Source: deal.ProvenanceManual, UpdatedAt: now},
					"phone": {Source: deal.ProvenanceWebsite, UpdatedAt: now},
				},
			},
		},
	}

	memRepo := newInMemoryDealRepo(seed)
	svc := NewDealService(memRepo, nil, nil, nil, nil)

	candidates := []ExtractedFieldApply{
		{Name: "name", Target: "party.name", Value: "AMARANTA JUVENIL", Confidence: 0.95},
		{Name: "phone", Target: "party.phone", Value: "11900000000", Confidence: 0.95},
		{Name: "document", Target: "party.document", Value: "684.205.731-08", Confidence: 0.95},
	}
	filtered := filterAutoApplicableFields(&seed.Parties[0], candidates)
	require.Len(t, filtered, 1)
	assert.Equal(t, "document", filtered[0].Name)

	updated, err := svc.ApplyExtractedFields(context.Background(), "tenant-1", seed.ID, "", "party-1", candidates, deal.ProvenanceAI, "doc-1", "system")
	require.NoError(t, err)
	p := updated.Parties[0]
	assert.Equal(t, "Amaranta Juvenil", p.Name)
	assert.Equal(t, deal.ProvenanceManual, p.FieldProvenance["name"].Source)
	assert.Equal(t, "(11) 92838-4433", p.Phone)
	assert.Equal(t, deal.ProvenanceWebsite, p.FieldProvenance["phone"].Source)
	assert.Equal(t, "684.205.731-08", p.Document)
	assert.Equal(t, deal.ProvenanceAI, p.FieldProvenance["document"].Source)

	// Operador pode validar/sobrescrever explicitamente via Revisão
	updated, err = svc.ApplyExtractedFields(context.Background(), "tenant-1", seed.ID, "", "party-1", []ExtractedFieldApply{
		{Name: "name", Target: "party.name", Value: "AMARANTA JUVENIL", Confidence: 0.95},
	}, deal.ProvenanceValidated, "doc-1", "broker-1")
	require.NoError(t, err)
	assert.Equal(t, "AMARANTA JUVENIL", updated.Parties[0].Name)
	assert.Equal(t, deal.ProvenanceValidated, updated.Parties[0].FieldProvenance["name"].Source)
}
