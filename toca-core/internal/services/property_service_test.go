package services

import (
	"context"
	"errors"
	"testing"

	"github.com/oginoino/toca-core/internal/domain/core/property"
	repository "github.com/oginoino/toca-core/internal/repositories"
	appctx "github.com/oginoino/toca/pkg/context"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// ─── fakes ───────────────────────────────────────────────────────────────────

// fakePropertyRepo é um repositório in-memory para os testes de PropertyService.
// Já existe propertyRepoStub em property_address_test.go, mas ela retorna
// "not implemented" para GetByID/GetAll/Update – aqui precisamos de controlo total.
type fakePropertyRepo struct {
	store             map[string]*property.Property
	createErr         error
	updateErr         error
	getByIDErr        error
	getAllErr          error
	lastGetByIDTenant string
}

func newFakePropertyRepo() *fakePropertyRepo {
	return &fakePropertyRepo{store: map[string]*property.Property{}}
}

func (r *fakePropertyRepo) Create(_ context.Context, p *property.Property) error {
	if r.createErr != nil {
		return r.createErr
	}
	r.store[p.ID] = p
	return nil
}

func (r *fakePropertyRepo) GetByID(ctx context.Context, id, tenantID string) (*property.Property, error) {
	r.lastGetByIDTenant, _ = appctx.GetTenantID(ctx)
	if r.getByIDErr != nil {
		return nil, r.getByIDErr
	}
	p, ok := r.store[id]
	if !ok || p.TenantID != tenantID {
		return nil, errors.New("property not found")
	}
	return p, nil
}

func (r *fakePropertyRepo) GetByIDs(_ context.Context, ids []string, tenantID string) ([]*property.Property, error) {
	var out []*property.Property
	for _, id := range ids {
		if p, ok := r.store[id]; ok && p.TenantID == tenantID {
			out = append(out, p)
		}
	}
	return out, nil
}

func (r *fakePropertyRepo) GetAll(_ context.Context, filter property.PropertyFilter) ([]*property.Property, int64, error) {
	if r.getAllErr != nil {
		return nil, 0, r.getAllErr
	}
	var out []*property.Property
	for _, p := range r.store {
		if filter.TenantID != "" && p.TenantID != filter.TenantID {
			continue
		}
		if filter.Status != "" && p.Status != filter.Status {
			continue
		}
		out = append(out, p)
	}
	return out, int64(len(out)), nil
}

func (r *fakePropertyRepo) Update(_ context.Context, p *property.Property) error {
	if r.updateErr != nil {
		return r.updateErr
	}
	r.store[p.ID] = p
	return nil
}

func (r *fakePropertyRepo) AppendImage(_ context.Context, id, tenantID string, img property.Image) (*property.Property, error) {
	p, ok := r.store[id]
	if !ok || p.TenantID != tenantID {
		return nil, errors.New("property not found")
	}
	p.Media.Images = append(p.Media.Images, img)
	return p, nil
}

func (r *fakePropertyRepo) Delete(_ context.Context, id, tenantID string) error {
	if _, ok := r.store[id]; !ok {
		return errors.New("property not found")
	}
	delete(r.store, id)
	return nil
}

func (r *fakePropertyRepo) ListSharedForPartner(_ context.Context, ownerTenantID string, _, _ []string) ([]*property.Property, error) {
	var out []*property.Property
	for _, p := range r.store {
		if p.TenantID == ownerTenantID && p.PartnershipPortfolio {
			out = append(out, p)
		}
	}
	return out, nil
}

// fakeCrossRepo implementa CrossTenantRepository com tabelas in-memory.
type fakeCrossRepo struct {
	brokers map[string]bool // "tenantID:id" → exists
	leads   map[string]bool
}

func (r *fakeCrossRepo) BrokerExists(_ context.Context, tenantID, id string) (bool, error) {
	return r.brokers[tenantID+":"+id], nil
}

func (r *fakeCrossRepo) LeadExists(_ context.Context, tenantID, id string) (bool, error) {
	return r.leads[tenantID+":"+id], nil
}

// Garante que fakePropertyRepo satisfaz a interface.
var _ repository.PropertyRepository = (*fakePropertyRepo)(nil)

// ─── helpers ─────────────────────────────────────────────────────────────────

func tenantCtx(tenantID string) context.Context {
	return appctx.WithTenantID(context.Background(), tenantID)
}

// validProperty devolve uma Property mínima válida (sem processamento de
// endereço — o AddressProcessor é nil, então o serviço cai no Normalize
// determinístico; para evitar falha de validação de endereço nos testes que
// não focam nisso, usamos um AddressProcessor fake).
func validProperty(id string) *property.Property {
	return &property.Property{
		ID:           id,
		Title:        "Apartamento Teste",
		Status:       property.PropertyStatusProspecting,
		PropertyType: property.PropertyTypeApartment,
		ListingType:  property.ListingTypeSale,
		Condition:    "new",
	}
}

// ─── Create ──────────────────────────────────────────────────────────────────

func TestPropertyService_Create_Success(t *testing.T) {
	repo := newFakePropertyRepo()
	processor := &addressProcessorStub{}
	svc := NewPropertyService(repo)
	svc.SetAddressProcessor(processor)

	ctx := tenantCtx("tenant-1")
	p := validProperty("prop-1")

	err := svc.Create(ctx, p)
	require.NoError(t, err)
	assert.Equal(t, "tenant-1", p.TenantID)
	assert.Equal(t, 1, processor.calls)
	_, ok := repo.store["prop-1"]
	assert.True(t, ok, "property should be persisted in repo")
}

func TestPropertyService_Create_NoTenantInContext(t *testing.T) {
	repo := newFakePropertyRepo()
	svc := NewPropertyService(repo)
	svc.SetAddressProcessor(&addressProcessorStub{})

	// Contexto sem tenant nem account → deve falhar
	err := svc.Create(context.Background(), validProperty("prop-x"))
	require.Error(t, err)
	assert.Contains(t, err.Error(), "tenant identification failed")
}

func TestPropertyService_Create_AddressProcessorFails(t *testing.T) {
	repo := newFakePropertyRepo()
	boom := errors.New("cep not found")
	svc := NewPropertyService(repo)
	svc.SetAddressProcessor(&addressProcessorStub{err: boom})

	err := svc.Create(tenantCtx("t1"), validProperty("p1"))
	require.Error(t, err)
	assert.ErrorIs(t, err, boom)
	assert.Empty(t, repo.store, "repo must NOT be called after address failure")
}

func TestPropertyService_Create_ExclusiveCaptureCannotBeShared(t *testing.T) {
	repo := newFakePropertyRepo()
	svc := NewPropertyService(repo)
	svc.SetAddressProcessor(&addressProcessorStub{})

	p := validProperty("p-excl")
	p.CaptureExclusivity = property.CaptureExclusivityExclusive
	p.PartnershipPortfolio = true

	err := svc.Create(tenantCtx("t1"), p)
	require.Error(t, err)
	assert.ErrorIs(t, err, ErrExclusiveCaptureNotShareable)
}

func TestPropertyService_Create_RepoError(t *testing.T) {
	repo := newFakePropertyRepo()
	repo.createErr = errors.New("db error")
	svc := NewPropertyService(repo)
	svc.SetAddressProcessor(&addressProcessorStub{})

	err := svc.Create(tenantCtx("t1"), validProperty("p1"))
	require.Error(t, err)
	assert.Contains(t, err.Error(), "db error")
}

// ─── Update ──────────────────────────────────────────────────────────────────

func TestPropertyService_Update_Success(t *testing.T) {
	repo := newFakePropertyRepo()
	svc := NewPropertyService(repo)
	svc.SetAddressProcessor(&addressProcessorStub{})
	ctx := tenantCtx("t1")

	// Pré-carrega a propriedade no store
	pre := validProperty("prop-upd")
	pre.TenantID = "t1"
	repo.store["prop-upd"] = pre

	upd := validProperty("prop-upd")
	upd.Title = "Título Atualizado"
	err := svc.Update(ctx, upd)
	require.NoError(t, err)
	assert.Equal(t, "Título Atualizado", repo.store["prop-upd"].Title)
	assert.Equal(t, "t1", upd.TenantID)
}

func TestPropertyService_Update_RepoError(t *testing.T) {
	repo := newFakePropertyRepo()
	repo.updateErr = errors.New("update failed")
	svc := NewPropertyService(repo)
	svc.SetAddressProcessor(&addressProcessorStub{})

	err := svc.Update(tenantCtx("t1"), validProperty("p1"))
	require.Error(t, err)
	assert.Contains(t, err.Error(), "update failed")
}

func TestPropertyService_Update_SharingConsistencyEnforced(t *testing.T) {
	repo := newFakePropertyRepo()
	svc := NewPropertyService(repo)
	svc.SetAddressProcessor(&addressProcessorStub{})

	p := validProperty("p1")
	p.CaptureExclusivity = property.CaptureExclusivityExclusive
	p.PartnershipPortfolio = true

	err := svc.Update(tenantCtx("t1"), p)
	require.Error(t, err)
	assert.ErrorIs(t, err, ErrExclusiveCaptureNotShareable)
}

func TestPropertyService_Update_NoTenantFails(t *testing.T) {
	repo := newFakePropertyRepo()
	svc := NewPropertyService(repo)
	svc.SetAddressProcessor(&addressProcessorStub{})

	err := svc.Update(context.Background(), validProperty("p1"))
	require.Error(t, err)
}

// ─── GetAll ──────────────────────────────────────────────────────────────────

func TestPropertyService_GetAll_WithStatusFilter(t *testing.T) {
	repo := newFakePropertyRepo()
	svc := NewPropertyService(repo)

	// Pré-carrega propriedades com status diferentes
	p1 := validProperty("p1")
	p1.TenantID = "t1"
	p1.Status = property.PropertyStatusPublished
	p2 := validProperty("p2")
	p2.TenantID = "t1"
	p2.Status = property.PropertyStatusProspecting
	repo.store["p1"] = p1
	repo.store["p2"] = p2

	filter := property.PropertyFilter{Status: property.PropertyStatusPublished}
	results, count, err := svc.GetAll(tenantCtx("t1"), filter)
	require.NoError(t, err)
	assert.Equal(t, int64(1), count)
	require.Len(t, results, 1)
	assert.Equal(t, "p1", results[0].ID)
}

func TestPropertyService_GetAll_EmptyResult(t *testing.T) {
	repo := newFakePropertyRepo()
	svc := NewPropertyService(repo)

	results, count, err := svc.GetAll(tenantCtx("t1"), property.PropertyFilter{})
	require.NoError(t, err)
	assert.Equal(t, int64(0), count)
	assert.Empty(t, results)
}

func TestPropertyService_GetAll_RepoError(t *testing.T) {
	repo := newFakePropertyRepo()
	repo.getAllErr = errors.New("repo unavailable")
	svc := NewPropertyService(repo)

	_, _, err := svc.GetAll(tenantCtx("t1"), property.PropertyFilter{})
	require.Error(t, err)
	assert.Contains(t, err.Error(), "repo unavailable")
}

func TestPropertyService_GetAll_TenantIsolation(t *testing.T) {
	repo := newFakePropertyRepo()
	svc := NewPropertyService(repo)

	p1 := validProperty("p1")
	p1.TenantID = "tenant-A"
	p2 := validProperty("p2")
	p2.TenantID = "tenant-B"
	repo.store["p1"] = p1
	repo.store["p2"] = p2

	results, count, err := svc.GetAll(tenantCtx("tenant-A"), property.PropertyFilter{})
	require.NoError(t, err)
	assert.Equal(t, int64(1), count)
	require.Len(t, results, 1)
	assert.Equal(t, "p1", results[0].ID)
}

// ─── Cross-repo (captação gate) ───────────────────────────────────────────────

func TestPropertyService_Create_ValidatesCapturingBrokerInTenant(t *testing.T) {
	repo := newFakePropertyRepo()
	cross := &fakeCrossRepo{
		brokers: map[string]bool{"t1:broker-known": true},
		leads:   map[string]bool{},
	}
	svc := NewPropertyServiceWithCrossRepo(repo, cross)
	svc.SetAddressProcessor(&addressProcessorStub{})

	// Broker desconhecido → deve rejeitar
	p := validProperty("p1")
	p.CapturingBrokers = []property.CapturingBrokerRef{{ID: "broker-unknown"}}
	err := svc.Create(tenantCtx("t1"), p)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "not found")
}

func TestPropertyService_Create_AcceptsKnownBroker(t *testing.T) {
	repo := newFakePropertyRepo()
	cross := &fakeCrossRepo{
		brokers: map[string]bool{"t1:broker-known": true},
		leads:   map[string]bool{},
	}
	svc := NewPropertyServiceWithCrossRepo(repo, cross)
	svc.SetAddressProcessor(&addressProcessorStub{})

	p := validProperty("p1")
	p.CapturingBrokers = []property.CapturingBrokerRef{{ID: "broker-known"}}
	err := svc.Create(tenantCtx("t1"), p)
	require.NoError(t, err)
}

// ─── GetByIDForTenant ─────────────────────────────────────────────────────────

func TestPropertyService_GetByIDForTenant_EmptyTenantFails(t *testing.T) {
	repo := newFakePropertyRepo()
	svc := NewPropertyService(repo)

	_, err := svc.GetByIDForTenant(context.Background(), "", "some-id")
	require.Error(t, err)
	assert.Contains(t, err.Error(), "tenant_id required")
}

func TestPropertyService_GetByIDForTenant_Found(t *testing.T) {
	repo := newFakePropertyRepo()
	svc := NewPropertyService(repo)

	p := validProperty("p1")
	p.TenantID = "t1"
	repo.store["p1"] = p

	got, err := svc.GetByIDForTenant(context.Background(), "t1", "p1")
	require.NoError(t, err)
	assert.Equal(t, "p1", got.ID)
	assert.Equal(t, "t1", repo.lastGetByIDTenant)
}

func TestPropertyService_ListingPurposeAndExpectedValue(t *testing.T) {
	t.Run("rent-only property normalizes listing_type and expected_value ignores zero sale_price", func(t *testing.T) {
		repo := newFakePropertyRepo()
		svc := NewPropertyService(repo)
		svc.SetAddressProcessor(&addressProcessorStub{})

		p := validProperty("p-rent")
		p.ListingType = property.ListingTypeSale // stale listing_type from caller
		p.AvailableFor = []property.ListingType{property.ListingTypeRent}
		p.Pricing.SalePrice = &property.Money{CurrentAmount: 0, OriginalAmount: 0, Currency: "BRL"}
		p.Pricing.RentPrice = &property.Money{CurrentAmount: 9000, OriginalAmount: 9000, Currency: "BRL"}

		require.NoError(t, svc.Create(tenantCtx("t1"), p))
		assert.Equal(t, property.ListingTypeRent, p.ListingType)
		assert.Equal(t, float64(9000), propertyExpectedValue(p))
		assert.Equal(t, float64(9000), propertyRentPrice(p))
		assert.Equal(t, float64(0), propertySalePrice(p))
	})

	t.Run("dual-purpose property preserves chosen primary listing_type and exposes both prices", func(t *testing.T) {
		repo := newFakePropertyRepo()
		svc := NewPropertyService(repo)
		svc.SetAddressProcessor(&addressProcessorStub{})

		p := validProperty("p-both")
		p.ListingType = property.ListingTypeRent
		p.AvailableFor = []property.ListingType{property.ListingTypeSale, property.ListingTypeRent}
		p.Pricing.SalePrice = &property.Money{CurrentAmount: 1450000, OriginalAmount: 1450000, Currency: "BRL"}
		p.Pricing.RentPrice = &property.Money{CurrentAmount: 6500, OriginalAmount: 6500, Currency: "BRL"}

		require.NoError(t, svc.Update(tenantCtx("t1"), p))
		assert.Equal(t, property.ListingTypeRent, p.ListingType)
		assert.Equal(t, float64(6500), propertyExpectedValue(p))
		assert.Equal(t, []string{"sale", "rent"}, propertyAvailableFor(p))
		assert.Equal(t, float64(1450000), propertySalePrice(p))
		assert.Equal(t, float64(6500), propertyRentPrice(p))
	})
}
