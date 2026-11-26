package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-financial/internal/domain/transaction"
	service "github.com/oginoino/toca/toca-financial/internal/services"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// fakeTransactionRepo implementa transaction.RepositoryInterface para testes.
type fakeTransactionRepo struct {
	createFunc           func(ctx context.Context, t *transaction.Transaction) error
	createBatchFunc      func(ctx context.Context, txs []*transaction.Transaction) error
	getByIDFunc          func(ctx context.Context, tenantID, id string) (*transaction.Transaction, error)
	getBySourceEventFunc func(ctx context.Context, tenantID, sourceEventID string) (*transaction.Transaction, error)
	updateFunc           func(ctx context.Context, t *transaction.Transaction) error
	deleteFunc           func(ctx context.Context, id, tenantID string) error
	listFunc             func(ctx context.Context, tenantID string, contractID string, limit, offset int64) ([]*transaction.Transaction, int64, error)
	searchFunc           func(ctx context.Context, tenantID string, filter transaction.SearchFilter) ([]*transaction.Transaction, int64, error)
}

var _ transaction.RepositoryInterface = (*fakeTransactionRepo)(nil)

func (f *fakeTransactionRepo) Create(ctx context.Context, t *transaction.Transaction) error {
	if f.createFunc != nil {
		return f.createFunc(ctx, t)
	}
	return nil
}
func (f *fakeTransactionRepo) CreateBatch(ctx context.Context, txs []*transaction.Transaction) error {
	if f.createBatchFunc != nil {
		return f.createBatchFunc(ctx, txs)
	}
	return nil
}
func (f *fakeTransactionRepo) GetByID(ctx context.Context, tenantID, id string) (*transaction.Transaction, error) {
	if f.getByIDFunc != nil {
		return f.getByIDFunc(ctx, tenantID, id)
	}
	return nil, transaction.ErrTransactionNotFound
}
func (f *fakeTransactionRepo) GetBySourceEventID(ctx context.Context, tenantID, sourceEventID string) (*transaction.Transaction, error) {
	if f.getBySourceEventFunc != nil {
		return f.getBySourceEventFunc(ctx, tenantID, sourceEventID)
	}
	return nil, nil
}
func (f *fakeTransactionRepo) Update(ctx context.Context, t *transaction.Transaction) error {
	if f.updateFunc != nil {
		return f.updateFunc(ctx, t)
	}
	return nil
}
func (f *fakeTransactionRepo) Delete(ctx context.Context, id, tenantID string) error {
	if f.deleteFunc != nil {
		return f.deleteFunc(ctx, id, tenantID)
	}
	return nil
}
func (f *fakeTransactionRepo) List(ctx context.Context, tenantID string, contractID string, limit, offset int64) ([]*transaction.Transaction, int64, error) {
	if f.listFunc != nil {
		return f.listFunc(ctx, tenantID, contractID, limit, offset)
	}
	return nil, 0, nil
}
func (f *fakeTransactionRepo) Search(ctx context.Context, tenantID string, filter transaction.SearchFilter) ([]*transaction.Transaction, int64, error) {
	if f.searchFunc != nil {
		return f.searchFunc(ctx, tenantID, filter)
	}
	return nil, 0, nil
}

// newTransactionHandlerRouter cria um roteador para testes de TransactionHandler.
func newTransactionHandlerRouter(repo transaction.RepositoryInterface) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	svc := service.NewTransactionService(repo)
	h := NewTransactionHandler(svc)
	r.POST("/transactions", h.Create)
	r.GET("/transactions", h.List)
	r.GET("/transactions/:id", h.GetByID)
	r.PUT("/transactions/:id", h.Update)
	r.DELETE("/transactions/:id", h.Delete)
	r.POST("/transactions/:id/reverse", h.Reverse)
	r.POST("/transactions/:id/cancel", h.Cancel)
	r.POST("/transactions/:id/settle", h.Settle)
	return r
}

// transacaoValida retorna uma transação de teste válida.
func transacaoValida(tenantID string) *transaction.Transaction {
	t := transaction.New("contrato-1", transaction.TypeReceita, "Descrição de teste", 100.0, time.Now(), tenantID)
	t.ID = "tx-001"
	return t
}

// ─── Testes de Create ─────────────────────────────────────────────────────────

func TestTransactionCreate_Success(t *testing.T) {
	// Arrange
	tenantID := "tenant-tx-1"
	var criado bool
	repo := &fakeTransactionRepo{
		getBySourceEventFunc: func(ctx context.Context, tenantID, sourceEventID string) (*transaction.Transaction, error) {
			return nil, nil
		},
		createFunc: func(ctx context.Context, tx *transaction.Transaction) error {
			criado = true
			return nil
		},
	}
	r := newTransactionHandlerRouter(repo)

	body := map[string]interface{}{
		"type":        "receita",
		"description": "Aluguel outubro",
		"value":       1000.0,
		"date":        time.Now().UTC().Format(time.RFC3339),
	}
	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/transactions", bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusCreated, rec.Code)
	assert.True(t, criado, "Create deveria ter sido chamado")
}

func TestTransactionCreate_SemTenant(t *testing.T) {
	// Arrange
	repo := &fakeTransactionRepo{}
	r := newTransactionHandlerRouter(repo)

	body := map[string]interface{}{
		"type":        "receita",
		"description": "Teste",
		"value":       100.0,
		"date":        time.Now().UTC().Format(time.RFC3339),
	}
	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/transactions", bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestTransactionCreate_BodyInvalido(t *testing.T) {
	// Arrange
	repo := &fakeTransactionRepo{}
	r := newTransactionHandlerRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/transactions", bytes.NewReader([]byte("not-json")))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-x")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

func TestTransactionCreate_TipoInvalido(t *testing.T) {
	// Arrange: tipo inválido retorna ValidationError (400)
	repo := &fakeTransactionRepo{}
	r := newTransactionHandlerRouter(repo)

	body := map[string]interface{}{
		"type":        "invalido",
		"description": "Teste",
		"value":       100.0,
		"date":        time.Now().UTC().Format(time.RFC3339),
	}
	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/transactions", bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-y")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

// ─── Testes de GetByID ────────────────────────────────────────────────────────

func TestTransactionGetByID_Success(t *testing.T) {
	// Arrange
	tenantID := "tenant-tx-2"
	txID := "tx-abc"
	repo := &fakeTransactionRepo{
		getByIDFunc: func(ctx context.Context, tid, id string) (*transaction.Transaction, error) {
			require.Equal(t, tenantID, tid)
			require.Equal(t, txID, id)
			tx := transacaoValida(tid)
			tx.ID = id
			return tx, nil
		},
	}
	r := newTransactionHandlerRouter(repo)

	req := httptest.NewRequest(http.MethodGet, fmt.Sprintf("/transactions/%s", txID), nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}

func TestTransactionGetByID_NaoEncontrado(t *testing.T) {
	// Arrange
	repo := &fakeTransactionRepo{
		getByIDFunc: func(ctx context.Context, tenantID, id string) (*transaction.Transaction, error) {
			return nil, transaction.ErrTransactionNotFound
		},
	}
	r := newTransactionHandlerRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/transactions/inexistente", nil)
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-z")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusNotFound, rec.Code)
}

func TestTransactionGetByID_SemTenant(t *testing.T) {
	// Arrange
	repo := &fakeTransactionRepo{}
	r := newTransactionHandlerRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/transactions/tx-1", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

// ─── Testes de Delete ─────────────────────────────────────────────────────────

func TestTransactionDelete_Success(t *testing.T) {
	// Arrange: o serviço de Delete primeiro chama GetByID, depois Delete.
	tenantID := "tenant-del-1"
	txID := "tx-del"
	var deletado bool
	existingTx := transacaoValida(tenantID)
	existingTx.ID = txID

	repo := &fakeTransactionRepo{
		getByIDFunc: func(ctx context.Context, tid, id string) (*transaction.Transaction, error) {
			return existingTx, nil
		},
		deleteFunc: func(ctx context.Context, id, tid string) error {
			deletado = true
			return nil
		},
	}
	r := newTransactionHandlerRouter(repo)

	req := httptest.NewRequest(http.MethodDelete, fmt.Sprintf("/transactions/%s", txID), nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
	assert.True(t, deletado)
}

func TestTransactionDelete_SemTenant(t *testing.T) {
	// Arrange
	repo := &fakeTransactionRepo{}
	r := newTransactionHandlerRouter(repo)

	req := httptest.NewRequest(http.MethodDelete, "/transactions/tx-del", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestTransactionDelete_NaoEncontrado(t *testing.T) {
	// Arrange
	repo := &fakeTransactionRepo{
		deleteFunc: func(ctx context.Context, id, tenantID string) error {
			return transaction.ErrTransactionNotFound
		},
	}
	r := newTransactionHandlerRouter(repo)

	req := httptest.NewRequest(http.MethodDelete, "/transactions/inexistente", nil)
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-x")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusNotFound, rec.Code)
}

// ─── Testes de List ───────────────────────────────────────────────────────────

func TestTransactionList_Success(t *testing.T) {
	// Arrange
	tenantID := "tenant-list-1"
	repo := &fakeTransactionRepo{
		listFunc: func(ctx context.Context, tid string, contractID string, limit, offset int64) ([]*transaction.Transaction, int64, error) {
			require.Equal(t, tenantID, tid)
			tx := transacaoValida(tid)
			return []*transaction.Transaction{tx}, 1, nil
		},
	}
	r := newTransactionHandlerRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/transactions", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}

func TestTransactionList_SemTenant(t *testing.T) {
	// Arrange
	repo := &fakeTransactionRepo{}
	r := newTransactionHandlerRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/transactions", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

// ─── Testes de Reverse ────────────────────────────────────────────────────────

func TestTransactionReverse_SemTenant(t *testing.T) {
	// Arrange
	repo := &fakeTransactionRepo{}
	r := newTransactionHandlerRouter(repo)

	body := map[string]interface{}{"reason": "Estorno solicitado"}
	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/transactions/tx-rev/reverse", bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestTransactionReverse_BodyInvalido(t *testing.T) {
	// Arrange
	repo := &fakeTransactionRepo{}
	r := newTransactionHandlerRouter(repo)

	// Body sem campo "reason" obrigatório
	body := map[string]interface{}{}
	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/transactions/tx-rev/reverse", bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-x")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

// ─── Testes de Cancel ─────────────────────────────────────────────────────────

func TestTransactionCancel_SemTenant(t *testing.T) {
	// Arrange
	repo := &fakeTransactionRepo{}
	r := newTransactionHandlerRouter(repo)

	body := map[string]interface{}{"reason": "Cancelado pelo operador"}
	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/transactions/tx-can/cancel", bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestTransactionCancel_BodyInvalido(t *testing.T) {
	// Arrange
	repo := &fakeTransactionRepo{}
	r := newTransactionHandlerRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/transactions/tx-can/cancel", bytes.NewReader([]byte("{}")))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-x")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

// ─── Testes de Update ─────────────────────────────────────────────────────────

func TestTransactionUpdate_Success(t *testing.T) {
	// Arrange
	tenantID := "tenant-upd-1"
	txID := "tx-upd-001"
	existingTx := transacaoValida(tenantID)
	existingTx.ID = txID

	repo := &fakeTransactionRepo{
		getByIDFunc: func(ctx context.Context, tid, id string) (*transaction.Transaction, error) {
			return existingTx, nil
		},
		updateFunc: func(ctx context.Context, t *transaction.Transaction) error {
			return nil
		},
	}
	r := newTransactionHandlerRouter(repo)

	body := map[string]interface{}{
		"description": "Aluguel atualizado",
	}
	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPut, fmt.Sprintf("/transactions/%s", txID), bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}

func TestTransactionUpdate_SemTenant(t *testing.T) {
	// Arrange
	repo := &fakeTransactionRepo{}
	r := newTransactionHandlerRouter(repo)

	body := map[string]interface{}{"description": "teste"}
	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPut, "/transactions/tx-1", bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestTransactionUpdate_NaoEncontrado(t *testing.T) {
	// Arrange
	repo := &fakeTransactionRepo{
		getByIDFunc: func(ctx context.Context, tenantID, id string) (*transaction.Transaction, error) {
			return nil, transaction.ErrTransactionNotFound
		},
	}
	r := newTransactionHandlerRouter(repo)

	body := map[string]interface{}{"description": "novo"}
	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPut, "/transactions/inexistente", bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-x")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusNotFound, rec.Code)
}

// ─── Testes de Settle ─────────────────────────────────────────────────────────

func TestTransactionSettle_SemTenant(t *testing.T) {
	// Arrange
	repo := &fakeTransactionRepo{}
	r := newTransactionHandlerRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/transactions/tx-1/settle", bytes.NewReader([]byte("{}")))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestTransactionSettle_NaoEncontrado(t *testing.T) {
	// Arrange: com proof_url para evitar o bloqueio por política de comprovante,
	// mas o repo retorna not found.
	repo := &fakeTransactionRepo{
		getByIDFunc: func(ctx context.Context, tenantID, id string) (*transaction.Transaction, error) {
			return nil, transaction.ErrTransactionNotFound
		},
	}
	r := newTransactionHandlerRouter(repo)

	// proof_url preenchida para ultrapassar o requireManualProof check
	body := map[string]interface{}{
		"proof_url": "https://example.com/comprovante.pdf",
	}
	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/transactions/tx-nf/settle", bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-x")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusNotFound, rec.Code)
}

// ─── Testes de Create com idempotência ───────────────────────────────────────

func TestTransactionCreate_ComSourceEventID(t *testing.T) {
	// Arrange: source_event_id faz o handler usar CreateFromRequest (idempotência)
	tenantID := "tenant-idem-1"
	sourceEventID := "evt-idem-001"
	criado := false

	repo := &fakeTransactionRepo{
		getBySourceEventFunc: func(ctx context.Context, tid, sid string) (*transaction.Transaction, error) {
			// Primeira chamada: ainda não existe
			return nil, nil
		},
		createFunc: func(ctx context.Context, tx *transaction.Transaction) error {
			criado = true
			return nil
		},
	}
	r := newTransactionHandlerRouter(repo)

	body := map[string]interface{}{
		"type":            "receita",
		"description":     "Aluguel com idempotência",
		"value":           1500.0,
		"date":            time.Now().UTC().Format(time.RFC3339),
		"source_event_id": sourceEventID,
	}
	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/transactions", bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusCreated, rec.Code)
	assert.True(t, criado, "Create foi chamado")
}

func TestTransactionCreate_ErroInterno(t *testing.T) {
	// Arrange: repo retorna erro inesperado
	repo := &fakeTransactionRepo{
		getBySourceEventFunc: func(ctx context.Context, tenantID, sourceEventID string) (*transaction.Transaction, error) {
			return nil, nil
		},
		createFunc: func(ctx context.Context, tx *transaction.Transaction) error {
			return errors.New("erro de banco")
		},
	}
	r := newTransactionHandlerRouter(repo)

	body := map[string]interface{}{
		"type":        "receita",
		"description": "Teste erro",
		"value":       100.0,
		"date":        time.Now().UTC().Format(time.RFC3339),
	}
	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/transactions", bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-err")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusInternalServerError, rec.Code)
}
