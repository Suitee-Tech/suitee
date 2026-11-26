package handlers

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-financial/internal/domain/transfer"
	service "github.com/oginoino/toca/toca-financial/internal/services"
	"github.com/stretchr/testify/assert"

	"github.com/gin-gonic/gin"
)

// newTransferExtendedRouter cria roteador com endpoints adicionais do TransferHandler.
// Reutiliza fakeTransferRepo definida em transfer_handler_new_test.go.
func newTransferExtendedRouter(repo transfer.RepositoryInterface) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := service.NewTransferService(repo)
	h := NewTransferHandler(svc)
	r := gin.New()
	r.POST("/transfers/:id/release-delinquency-hold", h.ReleaseDelinquencyHold)
	r.GET("/transfers/:id/receipt", h.Receipt)
	return r
}

// ─── Testes de ReleaseDelinquencyHold ────────────────────────────────────────

func TestTransferReleaseDelinquencyHold_SemTenant(t *testing.T) {
	// Arrange
	repo := &fakeTransferRepo{}
	r := newTransferExtendedRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/transfers/tr-1/release-delinquency-hold", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — sem tenant → 403
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestTransferReleaseDelinquencyHold_BodyInvalido(t *testing.T) {
	// Arrange
	tenantID := "tenant-tr-rel-1"
	repo := &fakeTransferRepo{}
	r := newTransferExtendedRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/transfers/tr-1/release-delinquency-hold", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — sem reason obrigatório → 400 (BindJSON falha com campo obrigatório)
	// ou 404 (repasse não encontrado). Ambos aceitáveis, o ponto é que não é 403.
	assert.NotEqual(t, http.StatusForbidden, rec.Code)
}

// ─── Testes de Receipt ────────────────────────────────────────────────────────

func TestTransferReceipt_SemTenant(t *testing.T) {
	// Arrange
	repo := &fakeTransferRepo{}
	r := newTransferExtendedRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/transfers/tr-1/receipt", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — sem tenant → 403
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestTransferReceipt_NaoEncontrado(t *testing.T) {
	// Arrange
	tenantID := "tenant-tr-rec-1"
	repo := &fakeTransferRepo{
		getByIDFunc: func(ctx context.Context, tenantID, id string) (*transfer.OwnerTransfer, error) {
			return nil, nil
		},
	}
	r := newTransferExtendedRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/transfers/tr-nao-existe/receipt", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — repasse não encontrado → 404
	assert.Equal(t, http.StatusNotFound, rec.Code)
}
