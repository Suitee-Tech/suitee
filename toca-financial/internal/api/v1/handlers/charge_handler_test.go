package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/service"
)

// A simple mock repo for integration tests
type mockChargeRepo struct {
	charges map[string]*charge.Charge
}

func (m *mockChargeRepo) Create(ctx context.Context, c *charge.Charge) error {
	m.charges[c.ID] = c
	return nil
}
func (m *mockChargeRepo) GetByID(ctx context.Context, tenantID, id string) (*charge.Charge, error) {
	c, ok := m.charges[id]
	if !ok {
		return nil, nil
	}
	return c, nil
}
func (m *mockChargeRepo) GetBySourceEventID(ctx context.Context, tenantID, sourceEventID string) (*charge.Charge, error) {
	if sourceEventID == "" {
		return nil, nil
	}
	for _, c := range m.charges {
		if c.TenantID == tenantID && c.SourceEventID == sourceEventID {
			return c, nil
		}
	}
	return nil, nil
}
func (m *mockChargeRepo) Update(ctx context.Context, c *charge.Charge) error {
	m.charges[c.ID] = c
	return nil
}
func (m *mockChargeRepo) List(ctx context.Context, tenantID, contractID, status, referenceMonth string, limit, offset int64) ([]*charge.Charge, int64, error) {
	return nil, 0, nil
}
func (m *mockChargeRepo) ListByPartyIDs(ctx context.Context, tenantID string, partyIDs []string, status, referenceMonth string, limit, offset int64) ([]*charge.Charge, int64, error) {
	return nil, 0, nil
}
func (m *mockChargeRepo) ListByLeadIDs(ctx context.Context, tenantID string, leadIDs []string, status, referenceMonth string, limit, offset int64) ([]*charge.Charge, int64, error) {
	return nil, 0, nil
}
func (m *mockChargeRepo) Search(ctx context.Context, tenantID string, filter charge.SearchFilter) ([]*charge.Charge, int64, error) {
	return nil, 0, nil
}
func (m *mockChargeRepo) ListOverdue(ctx context.Context, tenantID string) ([]*charge.Charge, error) {
	return nil, nil
}
func (m *mockChargeRepo) BulkUpdateStatus(ctx context.Context, tenantID string, ids []string, status charge.Status) error {
	return nil
}
func (m *mockChargeRepo) ListByIDs(ctx context.Context, tenantID string, ids []string) ([]*charge.Charge, error) {
	return nil, nil
}
func (m *mockChargeRepo) ListPendingPastDue(ctx context.Context, tenantID string) ([]*charge.Charge, error) {
	return nil, nil
}
func (m *mockChargeRepo) ListDistinctTenantIDs(ctx context.Context) ([]string, error) {
	return nil, nil
}
func (m *mockChargeRepo) ListByDealAndCustomer(ctx context.Context, dealID, accountID, role string) ([]*charge.Charge, error) {
	return nil, nil
}
func (m *mockChargeRepo) AgingReport(ctx context.Context, tenantID string) ([]charge.AgingBucket, error) {
	return nil, nil
}
func (m *mockChargeRepo) GetDelinquencyStats(ctx context.Context, tenantID string) (*charge.DelinquencyStats, error) {
	return nil, nil
}
func (m *mockChargeRepo) ListPendingNeedsReconcile(ctx context.Context, tenantID string, sinceMinutes int, batchLimit int64) ([]*charge.Charge, error) {
	return nil, nil
}
func (m *mockChargeRepo) TouchReconciledAt(ctx context.Context, tenantID, chargeID string) error {
	return nil
}

// seedCharge inserts a charge with the given status into the mock repo. Used
// by Cancel tests to set up fixtures without going through the Create flow.
func seedCharge(repo *mockChargeRepo, tenantID, id string, status charge.Status) *charge.Charge {
	c, _ := charge.New("c-1", "t-1", "o-1", "p-1", tenantID, charge.TypeRent, "Aluguel", "2024-01", 1000.0, time.Now().Add(24*time.Hour))
	c.ID = id
	c.Status = status
	repo.charges[id] = c
	return c
}

func setupCancelRouter(repo *mockChargeRepo) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := service.NewChargeService(repo, nil, nil)
	handler := NewChargeHandler(svc)
	r := gin.Default()
	r.Use(func(c *gin.Context) {
		ctx := pkgcontext.WithTenantID(c.Request.Context(), "tenant-123")
		c.Request = c.Request.WithContext(ctx)
		c.Next()
	})
	r.POST("/charges/:id/cancel", handler.CancelCharge)
	return r
}

func TestChargeHandler_Cancel_Success_Pending(t *testing.T) {
	repo := &mockChargeRepo{charges: make(map[string]*charge.Charge)}
	seedCharge(repo, "tenant-123", "ch-pending", charge.StatusPending)
	r := setupCancelRouter(repo)

	body, _ := json.Marshal(CancelChargeRequest{Reason: "Erro de digitação no valor"})
	req, _ := http.NewRequest("POST", "/charges/ch-pending/cancel", bytes.NewBuffer(body))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d. Body: %s", w.Code, w.Body.String())
	}
	if got := repo.charges["ch-pending"].Status; got != charge.StatusCancelled {
		t.Fatalf("expected status CANCELLED, got %s", got)
	}
}

func TestChargeHandler_Cancel_Success_Overdue(t *testing.T) {
	repo := &mockChargeRepo{charges: make(map[string]*charge.Charge)}
	seedCharge(repo, "tenant-123", "ch-overdue", charge.StatusOverdue)
	r := setupCancelRouter(repo)

	body, _ := json.Marshal(CancelChargeRequest{Reason: "Renegociação acordada"})
	req, _ := http.NewRequest("POST", "/charges/ch-overdue/cancel", bytes.NewBuffer(body))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d. Body: %s", w.Code, w.Body.String())
	}
	if got := repo.charges["ch-overdue"].Status; got != charge.StatusCancelled {
		t.Fatalf("expected status CANCELLED, got %s", got)
	}
}

func TestChargeHandler_Cancel_AlreadyPaid_Returns409(t *testing.T) {
	repo := &mockChargeRepo{charges: make(map[string]*charge.Charge)}
	seedCharge(repo, "tenant-123", "ch-paid", charge.StatusPaid)
	r := setupCancelRouter(repo)

	body, _ := json.Marshal(CancelChargeRequest{Reason: "tentativa indevida"})
	req, _ := http.NewRequest("POST", "/charges/ch-paid/cancel", bytes.NewBuffer(body))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusConflict {
		t.Fatalf("expected 409 for paid charge, got %d. Body: %s", w.Code, w.Body.String())
	}
	if got := repo.charges["ch-paid"].Status; got != charge.StatusPaid {
		t.Fatalf("status should remain PAID, got %s", got)
	}
}

func TestChargeHandler_Cancel_AlreadyCancelled_Returns409(t *testing.T) {
	repo := &mockChargeRepo{charges: make(map[string]*charge.Charge)}
	seedCharge(repo, "tenant-123", "ch-cancelled", charge.StatusCancelled)
	r := setupCancelRouter(repo)

	body, _ := json.Marshal(CancelChargeRequest{Reason: "duplicado"})
	req, _ := http.NewRequest("POST", "/charges/ch-cancelled/cancel", bytes.NewBuffer(body))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusConflict {
		t.Fatalf("expected 409 for cancelled charge, got %d. Body: %s", w.Code, w.Body.String())
	}
}

func TestChargeHandler_Cancel_MissingReason_Returns400(t *testing.T) {
	repo := &mockChargeRepo{charges: make(map[string]*charge.Charge)}
	seedCharge(repo, "tenant-123", "ch-pending", charge.StatusPending)
	r := setupCancelRouter(repo)

	// binding:"required" cobre o campo ausente; o handler também recusa
	// reason só com whitespace (regra adicional sobre o binding).
	body := []byte(`{"reason":"   "}`)
	req, _ := http.NewRequest("POST", "/charges/ch-pending/cancel", bytes.NewBuffer(body))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for empty reason, got %d. Body: %s", w.Code, w.Body.String())
	}
}

func TestChargeHandler_Cancel_NotFound_Returns404(t *testing.T) {
	repo := &mockChargeRepo{charges: make(map[string]*charge.Charge)}
	r := setupCancelRouter(repo)

	body, _ := json.Marshal(CancelChargeRequest{Reason: "qualquer"})
	req, _ := http.NewRequest("POST", "/charges/does-not-exist/cancel", bytes.NewBuffer(body))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for missing charge, got %d. Body: %s", w.Code, w.Body.String())
	}
}

func TestChargeHandler_Create(t *testing.T) {
	gin.SetMode(gin.TestMode)

	repo := &mockChargeRepo{charges: make(map[string]*charge.Charge)}
	svc := service.NewChargeService(repo, nil, nil)
	handler := NewChargeHandler(svc)

	r := gin.Default()
	// Mock tenant middleware
	r.Use(func(c *gin.Context) {
		ctx := pkgcontext.WithTenantID(c.Request.Context(), "tenant-123")
		c.Request = c.Request.WithContext(ctx)
		c.Next()
	})
	r.POST("/charges", handler.Create)

	reqBody := CreateChargeRequest{
		ContractID:     "c-1",
		TenantPartyID:  "t-1",
		OwnerID:        "o-1",
		PropertyID:     "p-1",
		Type:           charge.TypeRent,
		Description:    "Aluguel",
		ReferenceMonth: "2024-01",
		Amount:         1000.0,
		DueDate:        time.Now().Add(time.Hour * 24),
	}
	body, _ := json.Marshal(reqBody)

	req, _ := http.NewRequest("POST", "/charges", bytes.NewBuffer(body))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()

	r.ServeHTTP(w, req)

	if w.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d. Body: %s", w.Code, w.Body.String())
	}
}

// TestChargeHandler_GetByID_NotFound exercises the sentinel-error mapping:
// when the service returns charge.ErrNotFound, the handler must respond 404
// regardless of any wrapping the service applies to the message. Guards
// against the previous string-literal comparison silently flipping to 500.
func TestChargeHandler_GetByID_NotFound(t *testing.T) {
	gin.SetMode(gin.TestMode)

	repo := &mockChargeRepo{charges: make(map[string]*charge.Charge)}
	svc := service.NewChargeService(repo, nil, nil)
	handler := NewChargeHandler(svc)

	r := gin.Default()
	r.Use(func(c *gin.Context) {
		ctx := pkgcontext.WithTenantID(c.Request.Context(), "tenant-123")
		c.Request = c.Request.WithContext(ctx)
		c.Next()
	})
	r.GET("/charges/:id", handler.GetByID)

	req, _ := http.NewRequest("GET", "/charges/does-not-exist", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d. Body: %s", w.Code, w.Body.String())
	}
}
