package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-financial/internal/domain/transfer"
	service "github.com/oginoino/toca/toca-financial/internal/services"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// fakeTransferRepo implementa transfer.RepositoryInterface para testes.
type fakeTransferRepo struct {
	createFunc              func(ctx context.Context, t *transfer.OwnerTransfer) error
	getByIDFunc             func(ctx context.Context, tenantID, id string) (*transfer.OwnerTransfer, error)
	getByContractMonthFunc  func(ctx context.Context, tenantID, contractID, referenceMonth string) (*transfer.OwnerTransfer, error)
	updateFunc              func(ctx context.Context, t *transfer.OwnerTransfer) error
	listFunc                func(ctx context.Context, tenantID, contractID, ownerID, status, referenceMonth string, limit, offset int64) ([]*transfer.OwnerTransfer, int64, error)
	listByOwnerLeadIDsFunc  func(ctx context.Context, tenantID string, ownerLeadIDs []string, filter transfer.PortalListFilter) ([]*transfer.OwnerTransfer, int64, error)
	updateStatusFunc        func(ctx context.Context, tenantID, id string, status transfer.Status) error
	searchFunc              func(ctx context.Context, tenantID string, filter transfer.SearchFilter) ([]*transfer.OwnerTransfer, int64, error)
}

var _ transfer.RepositoryInterface = (*fakeTransferRepo)(nil)

func (f *fakeTransferRepo) Create(ctx context.Context, t *transfer.OwnerTransfer) error {
	if f.createFunc != nil {
		return f.createFunc(ctx, t)
	}
	return nil
}
func (f *fakeTransferRepo) GetByID(ctx context.Context, tenantID, id string) (*transfer.OwnerTransfer, error) {
	if f.getByIDFunc != nil {
		return f.getByIDFunc(ctx, tenantID, id)
	}
	return nil, nil
}
func (f *fakeTransferRepo) GetByContractMonth(ctx context.Context, tenantID, contractID, referenceMonth string) (*transfer.OwnerTransfer, error) {
	if f.getByContractMonthFunc != nil {
		return f.getByContractMonthFunc(ctx, tenantID, contractID, referenceMonth)
	}
	return nil, nil
}
func (f *fakeTransferRepo) Update(ctx context.Context, t *transfer.OwnerTransfer) error {
	if f.updateFunc != nil {
		return f.updateFunc(ctx, t)
	}
	return nil
}
func (f *fakeTransferRepo) List(ctx context.Context, tenantID, contractID, ownerID, status, referenceMonth string, limit, offset int64) ([]*transfer.OwnerTransfer, int64, error) {
	if f.listFunc != nil {
		return f.listFunc(ctx, tenantID, contractID, ownerID, status, referenceMonth, limit, offset)
	}
	return nil, 0, nil
}
func (f *fakeTransferRepo) ListByOwnerLeadIDs(ctx context.Context, tenantID string, ownerLeadIDs []string, filter transfer.PortalListFilter) ([]*transfer.OwnerTransfer, int64, error) {
	if f.listByOwnerLeadIDsFunc != nil {
		return f.listByOwnerLeadIDsFunc(ctx, tenantID, ownerLeadIDs, filter)
	}
	return nil, 0, nil
}
func (f *fakeTransferRepo) UpdateStatus(ctx context.Context, tenantID, id string, status transfer.Status) error {
	if f.updateStatusFunc != nil {
		return f.updateStatusFunc(ctx, tenantID, id, status)
	}
	return nil
}
func (f *fakeTransferRepo) Search(ctx context.Context, tenantID string, filter transfer.SearchFilter) ([]*transfer.OwnerTransfer, int64, error) {
	if f.searchFunc != nil {
		return f.searchFunc(ctx, tenantID, filter)
	}
	return nil, 0, nil
}

// newTransferHandlerTestRouter cria um roteador gin de testes para TransferHandler.
func newTransferHandlerTestRouter(repo transfer.RepositoryInterface) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	svc := service.NewTransferService(repo)
	h := NewTransferHandler(svc)
	r.POST("/transfers", h.Create)
	r.GET("/transfers", h.List)
	r.GET("/transfers/:id", h.GetByID)
	return r
}

// transferValido cria um OwnerTransfer de exemplo para testes.
func transferValido(tenantID string) *transfer.OwnerTransfer {
	return &transfer.OwnerTransfer{
		ID:             "tr-001",
		TenantID:       tenantID,
		ContractID:     "contrato-1",
		OwnerID:        "owner-1",
		PropertyID:     "property-1",
		ReferenceMonth: "2024-10",
		GrossRent:      3000.0,
		AdminFeePercent: 10.0,
		Status:         transfer.StatusPending,
		CreatedAt:      time.Now(),
		UpdatedAt:      time.Now(),
	}
}

// ─── Testes de Create ─────────────────────────────────────────────────────────

func TestTransferCreate_SemTenant(t *testing.T) {
	// Arrange
	repo := &fakeTransferRepo{}
	r := newTransferHandlerTestRouter(repo)

	body := map[string]interface{}{
		"contract_id":      "contrato-1",
		"owner_id":         "owner-1",
		"property_id":      "prop-1",
		"reference_month":  "2024-10",
		"gross_rent":       3000.0,
		"admin_fee_percent": 10.0,
	}
	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/transfers", bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestTransferCreate_BodyInvalido(t *testing.T) {
	// Arrange: falta contract_id obrigatório
	repo := &fakeTransferRepo{}
	r := newTransferHandlerTestRouter(repo)

	body := map[string]interface{}{
		"gross_rent": 3000.0,
	}
	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/transfers", bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-x")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

func TestTransferCreate_Success(t *testing.T) {
	// Arrange
	tenantID := "tenant-tr-1"
	var criado bool
	repo := &fakeTransferRepo{
		getByContractMonthFunc: func(ctx context.Context, tenantID, contractID, referenceMonth string) (*transfer.OwnerTransfer, error) {
			return nil, nil
		},
		createFunc: func(ctx context.Context, t *transfer.OwnerTransfer) error {
			criado = true
			return nil
		},
	}
	r := newTransferHandlerTestRouter(repo)

	body := map[string]interface{}{
		"contract_id":       "contrato-1",
		"owner_id":          "owner-1",
		"property_id":       "prop-1",
		"reference_month":   "2024-10",
		"gross_rent":        3000.0,
		"admin_fee_percent": 10.0,
	}
	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/transfers", bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusCreated, rec.Code)
	assert.True(t, criado)
}

// ─── Testes de List ───────────────────────────────────────────────────────────

func TestTransferList_Success(t *testing.T) {
	// Arrange
	tenantID := "tenant-tr-list-1"
	repo := &fakeTransferRepo{
		listFunc: func(ctx context.Context, tid, contractID, ownerID, status, referenceMonth string, limit, offset int64) ([]*transfer.OwnerTransfer, int64, error) {
			require.Equal(t, tenantID, tid)
			return []*transfer.OwnerTransfer{transferValido(tid)}, 1, nil
		},
	}
	r := newTransferHandlerTestRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/transfers", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}

func TestTransferList_SemTenant(t *testing.T) {
	// Arrange
	repo := &fakeTransferRepo{}
	r := newTransferHandlerTestRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/transfers", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestTransferList_ComFiltros(t *testing.T) {
	// Arrange
	tenantID := "tenant-tr-list-2"
	repo := &fakeTransferRepo{
		listFunc: func(ctx context.Context, tid, contractID, ownerID, status, referenceMonth string, limit, offset int64) ([]*transfer.OwnerTransfer, int64, error) {
			return nil, 0, nil
		},
	}
	r := newTransferHandlerTestRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/transfers?contract_id=cnt-1&owner_id=own-1&status=PENDING&reference_month=2024-10", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}

// ─── Testes de GetByID ────────────────────────────────────────────────────────

func TestTransferGetByID_Success(t *testing.T) {
	// Arrange
	tenantID := "tenant-tr-get-1"
	trID := "tr-abc"
	repo := &fakeTransferRepo{
		getByIDFunc: func(ctx context.Context, tid, id string) (*transfer.OwnerTransfer, error) {
			require.Equal(t, tenantID, tid)
			require.Equal(t, trID, id)
			tr := transferValido(tid)
			tr.ID = id
			return tr, nil
		},
	}
	r := newTransferHandlerTestRouter(repo)

	req := httptest.NewRequest(http.MethodGet, fmt.Sprintf("/transfers/%s", trID), nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}

func TestTransferGetByID_SemTenant(t *testing.T) {
	// Arrange
	repo := &fakeTransferRepo{}
	r := newTransferHandlerTestRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/transfers/tr-1", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestTransferGetByID_NaoEncontrado(t *testing.T) {
	// Arrange
	repo := &fakeTransferRepo{
		getByIDFunc: func(ctx context.Context, tenantID, id string) (*transfer.OwnerTransfer, error) {
			return nil, nil // nil, nil = não encontrado
		},
	}
	r := newTransferHandlerTestRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/transfers/inexistente", nil)
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-x")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusNotFound, rec.Code)
}
