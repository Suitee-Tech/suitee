package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-financial/internal/domain/collection"
	"github.com/oginoino/toca/toca-financial/internal/services"
	"github.com/stretchr/testify/assert"
)

// newCollectionAgreementRouter cria um roteador gin de testes com as rotas de acordo.
// Reutiliza o collectionRepoCompleto já definido em collection_handler_full_test.go.
func newCollectionAgreementRouter(repo collection.RepositoryInterface) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := services.NewCollectionService(repo)
	h := NewCollectionHandler(svc)
	r := gin.New()
	r.POST("/collections/:id/agreement", h.CreateAgreement)
	r.GET("/collections/:id/agreement", h.GetAgreement)
	r.POST("/collections/:id/agreement/break", h.BreakAgreement)
	r.POST("/collections/:id/agreement/cancel", h.CancelAgreement)
	r.POST("/collections/:id/judicial/outcome", h.RegisterJudicialOutcome)
	r.PUT("/collections/:id/guarantee/status", h.UpdateGuaranteeStatus)
	return r
}

// collectionRepoSoLeitura é um fake mínimo que apenas suporta GetByID.
type collectionRepoSoLeitura struct {
	items map[string]*collection.Collection
}

func newCollectionRepoSoLeitura() *collectionRepoSoLeitura {
	return &collectionRepoSoLeitura{items: map[string]*collection.Collection{}}
}

func (r *collectionRepoSoLeitura) Create(_ context.Context, c *collection.Collection) error         { return nil }
func (r *collectionRepoSoLeitura) CreateIdempotent(_ context.Context, c *collection.Collection) error { return nil }
func (r *collectionRepoSoLeitura) GetByID(_ context.Context, _, id string) (*collection.Collection, error) {
	c, ok := r.items[id]
	if !ok {
		return nil, nil
	}
	return c, nil
}
func (r *collectionRepoSoLeitura) Update(_ context.Context, c *collection.Collection) error  { return nil }
func (r *collectionRepoSoLeitura) List(_ context.Context, _, _ string, _, _ int64) ([]*collection.Collection, int64, error) {
	return nil, 0, nil
}
func (r *collectionRepoSoLeitura) AddAction(_ context.Context, _, _ string, _ collection.Action) error { return nil }
func (r *collectionRepoSoLeitura) FindByChargeID(_ context.Context, _, _ string) (*collection.Collection, error) {
	return nil, nil
}
func (r *collectionRepoSoLeitura) FindByContract(_ context.Context, _, _ string) ([]*collection.Collection, error) {
	return nil, nil
}
func (r *collectionRepoSoLeitura) FindActiveByDebtor(_ context.Context, _, _ string) (*collection.Collection, error) {
	return nil, nil
}
func (r *collectionRepoSoLeitura) GetStats(_ context.Context, _ string) (*collection.CollectionStats, error) {
	return &collection.CollectionStats{}, nil
}

var _ collection.RepositoryInterface = (*collectionRepoSoLeitura)(nil)

// ─── Testes de CreateAgreement ────────────────────────────────────────────────

func TestCollectionCreateAgreement_SemTenant(t *testing.T) {
	// Arrange
	repo := newCollectionRepoSoLeitura()
	r := newCollectionAgreementRouter(repo)

	body := map[string]interface{}{
		"total_amount":  2500.0,
		"installments":  3,
		"first_due_date": "2024-11-01",
	}
	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/collections/col-1/agreement", bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestCollectionCreateAgreement_BodyInvalido(t *testing.T) {
	// Arrange
	repo := newCollectionRepoSoLeitura()
	r := newCollectionAgreementRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/collections/col-1/agreement", bytes.NewReader([]byte("not-json")))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-x")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

func TestCollectionCreateAgreement_DataInvalida(t *testing.T) {
	// Arrange: first_due_date com formato inválido
	repo := newCollectionRepoSoLeitura()
	r := newCollectionAgreementRouter(repo)

	body := map[string]interface{}{
		"total_amount":   2500.0,
		"installments":   3,
		"first_due_date": "data-invalida",
	}
	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/collections/col-1/agreement", bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-x")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

// ─── Testes de GetAgreement ───────────────────────────────────────────────────

func TestCollectionGetAgreement_SemTenant(t *testing.T) {
	// Arrange
	repo := newCollectionRepoSoLeitura()
	r := newCollectionAgreementRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/collections/col-1/agreement", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestCollectionGetAgreement_NaoEncontrado(t *testing.T) {
	// Arrange: sem agreementRepo configurado → serviço retorna "agreement repository is required"
	repo := newCollectionRepoSoLeitura()
	r := newCollectionAgreementRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/collections/col-inexistente/agreement", nil)
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-x")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert – sem agreementRepo configurado → 500 (InternalError)
	assert.Equal(t, http.StatusInternalServerError, rec.Code)
}

// ─── Testes de BreakAgreement ─────────────────────────────────────────────────

func TestCollectionBreakAgreement_SemTenant(t *testing.T) {
	// Arrange
	repo := newCollectionRepoSoLeitura()
	r := newCollectionAgreementRouter(repo)

	body := map[string]interface{}{"reason": "Inadimplência do devedor"}
	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/collections/col-1/agreement/break", bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestCollectionBreakAgreement_BodyInvalido(t *testing.T) {
	// Arrange: falta "reason" obrigatório
	repo := newCollectionRepoSoLeitura()
	r := newCollectionAgreementRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/collections/col-1/agreement/break", bytes.NewReader([]byte("{}")))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-x")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

// ─── Testes de CancelAgreement ────────────────────────────────────────────────

func TestCollectionCancelAgreement_SemTenant(t *testing.T) {
	// Arrange
	repo := newCollectionRepoSoLeitura()
	r := newCollectionAgreementRouter(repo)

	body := map[string]interface{}{"reason": "Cancelado pelo operador"}
	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/collections/col-1/agreement/cancel", bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestCollectionCancelAgreement_BodyInvalido(t *testing.T) {
	// Arrange: falta "reason" obrigatório
	repo := newCollectionRepoSoLeitura()
	r := newCollectionAgreementRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/collections/col-1/agreement/cancel", bytes.NewReader([]byte("{}")))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-x")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

// ─── Testes de RegisterJudicialOutcome ────────────────────────────────────────

func TestCollectionRegisterJudicialOutcome_SemTenant(t *testing.T) {
	// Arrange
	repo := newCollectionRepoSoLeitura()
	r := newCollectionAgreementRouter(repo)

	body := map[string]interface{}{
		"status": "ACORDO",
		"notes":  "Homologado pelo juiz",
	}
	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/collections/col-1/judicial/outcome", bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestCollectionRegisterJudicialOutcome_BodyInvalido(t *testing.T) {
	// Arrange: falta "status" obrigatório
	repo := newCollectionRepoSoLeitura()
	r := newCollectionAgreementRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/collections/col-1/judicial/outcome", bytes.NewReader([]byte("{}")))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-x")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

// ─── Testes de UpdateGuaranteeStatus ─────────────────────────────────────────

func TestCollectionUpdateGuaranteeStatus_SemTenant(t *testing.T) {
	// Arrange
	repo := newCollectionRepoSoLeitura()
	r := newCollectionAgreementRouter(repo)

	body := map[string]interface{}{
		"status": "ACTIVE",
	}
	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPut, "/collections/col-1/guarantee/status", bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestCollectionUpdateGuaranteeStatus_BodyInvalido(t *testing.T) {
	// Arrange: body inválido
	repo := newCollectionRepoSoLeitura()
	r := newCollectionAgreementRouter(repo)

	req := httptest.NewRequest(http.MethodPut, "/collections/col-1/guarantee/status", bytes.NewReader([]byte("bad-json")))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-x")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}
