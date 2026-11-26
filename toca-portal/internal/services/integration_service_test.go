package services

import (
	"context"
	"errors"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/oginoino/toca/toca-portal/internal/domain/integration"
)

// fakeIntegrationRepo implementa integration.Repository para testes unitários.
type fakeIntegrationRepo struct {
	integration.Repository // embed para não precisar implementar tudo
	store                  map[string]*integration.PortalIntegration
	byPortal               map[string]*integration.PortalIntegration // tenantID+portal
	createErr              error
	updateErr              error
	deleteErr              error
}

func newFakeIntegrationRepo() *fakeIntegrationRepo {
	return &fakeIntegrationRepo{
		store:    make(map[string]*integration.PortalIntegration),
		byPortal: make(map[string]*integration.PortalIntegration),
	}
}

func (r *fakeIntegrationRepo) Create(_ context.Context, integ *integration.PortalIntegration) error {
	if r.createErr != nil {
		return r.createErr
	}
	r.store[integ.ID] = integ
	r.byPortal[integ.TenantID+":"+string(integ.Portal)] = integ
	return nil
}

func (r *fakeIntegrationRepo) GetByID(_ context.Context, tenantID, id string) (*integration.PortalIntegration, error) {
	integ, ok := r.store[id]
	if !ok || integ.TenantID != tenantID {
		return nil, integration.ErrNotFound
	}
	return integ, nil
}

func (r *fakeIntegrationRepo) GetByIDAnyTenant(_ context.Context, id string) (*integration.PortalIntegration, error) {
	integ, ok := r.store[id]
	if !ok {
		return nil, integration.ErrNotFound
	}
	return integ, nil
}

func (r *fakeIntegrationRepo) GetByFeedToken(_ context.Context, token string) (*integration.PortalIntegration, error) {
	for _, integ := range r.store {
		if integ.FeedToken == token {
			return integ, nil
		}
	}
	return nil, integration.ErrNotFound
}

func (r *fakeIntegrationRepo) GetByTenantAndPortal(_ context.Context, tenantID string, portal integration.PortalType) (*integration.PortalIntegration, error) {
	integ, ok := r.byPortal[tenantID+":"+string(portal)]
	if !ok {
		return nil, nil // nil, nil = não existe (sem erro)
	}
	return integ, nil
}

func (r *fakeIntegrationRepo) Update(_ context.Context, tenantID string, integ *integration.PortalIntegration) error {
	if r.updateErr != nil {
		return r.updateErr
	}
	if integ.TenantID != tenantID {
		return integration.ErrNotFound
	}
	r.store[integ.ID] = integ
	return nil
}

func (r *fakeIntegrationRepo) Delete(_ context.Context, tenantID, id string) error {
	if r.deleteErr != nil {
		return r.deleteErr
	}
	integ, ok := r.store[id]
	if !ok || integ.TenantID != tenantID {
		return integration.ErrNotFound
	}
	delete(r.store, id)
	delete(r.byPortal, tenantID+":"+string(integ.Portal))
	return nil
}

func (r *fakeIntegrationRepo) ListByTenant(_ context.Context, tenantID string) ([]*integration.PortalIntegration, error) {
	var out []*integration.PortalIntegration
	for _, integ := range r.store {
		if integ.TenantID == tenantID {
			out = append(out, integ)
		}
	}
	return out, nil
}

func (r *fakeIntegrationRepo) ListActive(_ context.Context) ([]*integration.PortalIntegration, error) {
	var out []*integration.PortalIntegration
	for _, integ := range r.store {
		if integ.Status == integration.IntegrationActive {
			out = append(out, integ)
		}
	}
	return out, nil
}

// helpers

func newIntegrationService(repo *fakeIntegrationRepo) *IntegrationService {
	return NewIntegrationService(repo, "https://portal.suitee.com.br")
}

func validCreateArgs() (string, integration.PortalType, string, string, string, string, string, integration.FeedPropertyFilter) {
	return "tenant-1",
		integration.PortalZAP,
		"João Silva",
		"joao@imobiliaria.com.br",
		"11999991234",
		"24h",
		"STANDARD",
		integration.FeedPropertyFilter{}
}

// Testes

func TestIntegrationService_Create_HappyPath(t *testing.T) {
	repo := newFakeIntegrationRepo()
	svc := newIntegrationService(repo)

	tenantID, portal, name, email, phone, freq, pub, filter := validCreateArgs()
	integ, err := svc.Create(context.Background(), tenantID, portal, name, email, phone, freq, pub, filter)

	require.NoError(t, err)
	require.NotNil(t, integ)
	assert.Equal(t, tenantID, integ.TenantID)
	assert.Equal(t, portal, integ.Portal)
	assert.Equal(t, integration.IntegrationActive, integ.Status)
	assert.NotEmpty(t, integ.ID)
	assert.NotEmpty(t, integ.FeedURL)
	assert.Contains(t, integ.FeedURL, "https://portal.suitee.com.br")
	assert.NotEmpty(t, integ.WebhookURL)
	assert.Contains(t, integ.WebhookURL, integ.ID)
	assert.Equal(t, 1, len(repo.store), "deve ter 1 integração no repositório")
}

func TestIntegrationService_Create_DuplicatePortalIsRejected(t *testing.T) {
	repo := newFakeIntegrationRepo()
	svc := newIntegrationService(repo)

	tenantID, portal, name, email, phone, freq, pub, filter := validCreateArgs()
	_, err := svc.Create(context.Background(), tenantID, portal, name, email, phone, freq, pub, filter)
	require.NoError(t, err)

	// Segunda criação para o mesmo tenant+portal
	_, err = svc.Create(context.Background(), tenantID, portal, name, email, phone, freq, pub, filter)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "already exists")
	assert.Equal(t, 1, len(repo.store), "não deve inserir a segunda vez")
}

func TestIntegrationService_Create_ChavesNaMaoStartsPendingHomologation(t *testing.T) {
	repo := newFakeIntegrationRepo()
	svc := newIntegrationService(repo)

	integ, err := svc.Create(context.Background(),
		"tenant-99", integration.PortalChavesNaMao,
		"Maria", "maria@imob.com", "11999990000", "12h", "STANDARD",
		integration.FeedPropertyFilter{},
	)
	require.NoError(t, err)
	assert.Equal(t, integration.IntegrationPendingHomologation, integ.Status,
		"ChavesNaMao deve nascer como pending_homologation")
	assert.Equal(t, "provider_xml", integ.FeedFormat)
}

func TestIntegrationService_Create_InvalidEmailFails(t *testing.T) {
	repo := newFakeIntegrationRepo()
	svc := newIntegrationService(repo)

	_, err := svc.Create(context.Background(),
		"tenant-1", integration.PortalZAP,
		"João", "nao-e-email", "11999991234", "24h", "STANDARD",
		integration.FeedPropertyFilter{},
	)
	require.Error(t, err, "e-mail inválido deve retornar erro de validação")
}

func TestIntegrationService_GetByID_OtherTenantReturnsNotFound(t *testing.T) {
	repo := newFakeIntegrationRepo()
	svc := newIntegrationService(repo)

	integ, err := svc.Create(context.Background(),
		"tenant-A", integration.PortalVivaReal, // PortalVivaReal = "vivareal"
		"Carlos", "carlos@imob.com", "11999990011", "6h", "PREMIUM",
		integration.FeedPropertyFilter{},
	)
	require.NoError(t, err)

	// Tenant-B tenta buscar integração do tenant-A
	_, err = svc.GetByID(context.Background(), "tenant-B", integ.ID)
	require.Error(t, err)
	assert.True(t, errors.Is(err, integration.ErrNotFound),
		"cross-tenant GetByID deve devolver ErrNotFound, não vazamento de dados")
}

func TestIntegrationService_Delete_RemovesFromStore(t *testing.T) {
	repo := newFakeIntegrationRepo()
	svc := newIntegrationService(repo)

	tenantID, portal, name, email, phone, freq, pub, filter := validCreateArgs()
	integ, err := svc.Create(context.Background(), tenantID, portal, name, email, phone, freq, pub, filter)
	require.NoError(t, err)

	err = svc.Delete(context.Background(), tenantID, integ.ID)
	require.NoError(t, err)
	assert.Equal(t, 0, len(repo.store), "após delete o store deve estar vazio")
}

func TestIntegrationService_Delete_OtherTenantFails(t *testing.T) {
	repo := newFakeIntegrationRepo()
	svc := newIntegrationService(repo)

	integ, err := svc.Create(context.Background(),
		"tenant-X", integration.PortalOLX,
		"Bia", "bia@imob.com", "11999991111", "24h", "STANDARD",
		integration.FeedPropertyFilter{},
	)
	require.NoError(t, err)

	err = svc.Delete(context.Background(), "tenant-Y", integ.ID)
	require.Error(t, err, "tenant diferente não deve conseguir deletar integração alheia")
}

func TestIntegrationService_ListByTenant_IsolatesTenants(t *testing.T) {
	repo := newFakeIntegrationRepo()
	svc := newIntegrationService(repo)

	_, err := svc.Create(context.Background(),
		"tenant-1", integration.PortalZAP,
		"João", "joao@imob.com", "11999991234", "24h", "STANDARD",
		integration.FeedPropertyFilter{},
	)
	require.NoError(t, err)

	_, err = svc.Create(context.Background(),
		"tenant-2", integration.PortalVivaReal, // PortalVivaReal = "vivareal"
		"Ana", "ana@imob.com", "11999994321", "12h", "PREMIUM",
		integration.FeedPropertyFilter{},
	)
	require.NoError(t, err)

	list1, err := svc.ListByTenant(context.Background(), "tenant-1")
	require.NoError(t, err)
	assert.Len(t, list1, 1)
	assert.Equal(t, "tenant-1", list1[0].TenantID)

	list2, err := svc.ListByTenant(context.Background(), "tenant-2")
	require.NoError(t, err)
	assert.Len(t, list2, 1)
	assert.Equal(t, "tenant-2", list2[0].TenantID)
}

func TestIntegrationService_CreateWithOptions_PushAPISetsPendingHomologation(t *testing.T) {
	repo := newFakeIntegrationRepo()
	svc := newIntegrationService(repo)

	integ, err := svc.CreateWithOptions(context.Background(),
		"tenant-push", integration.PortalZAP,
		integration.TransportPushAPI, // transport
		"ext-acc-123",                // externalAccountID
		"",                           // webhookSecret
		"Marcos", "marcos@imob.com", "11999990022", "24h", "STANDARD",
		integration.FeedPropertyFilter{},
	)
	require.NoError(t, err)
	assert.Equal(t, integration.IntegrationPendingHomologation, integ.Status,
		"push_api deve nascer como pending_homologation")
	assert.Equal(t, "provider_xml", integ.FeedFormat)
	assert.Equal(t, "ext-acc-123", integ.ExternalAccountID)
}
