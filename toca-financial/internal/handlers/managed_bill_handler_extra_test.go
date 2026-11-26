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
	appcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-financial/internal/domain/managed_bill"
	service "github.com/oginoino/toca/toca-financial/internal/services"
	"github.com/stretchr/testify/assert"
)

// ─── GetByID ──────────────────────────────────────────────────────────────────

func TestManagedBillGetByID_SemTenantRetorna403(t *testing.T) {
	// Arrange — sem tenant no contexto
	gin.SetMode(gin.TestMode)
	stub := &managedBillHandlerStub{}
	r := gin.New()
	r.GET("/managed-bills/:id", NewManagedBillHandler(stub).GetByID)

	req := httptest.NewRequest(http.MethodGet, "/managed-bills/bill-1", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestManagedBillGetByID_SucessoRetornaBill(t *testing.T) {
	// Arrange
	gin.SetMode(gin.TestMode)
	bill := &managed_bill.ManagedBill{ID: "bill-42", Status: managed_bill.StatusReserved, TenantID: "tenant-a", Version: 1}
	stub := &managedBillHandlerStub{
		getFn: func(_ context.Context, tenantID, id string) (*managed_bill.ManagedBill, error) {
			return bill, nil
		},
	}
	r := gin.New()
	r.GET("/managed-bills/:id", NewManagedBillHandler(stub).GetByID)

	req := httptest.NewRequest(http.MethodGet, "/managed-bills/bill-42", nil)
	ctx := appcontext.WithTenantID(req.Context(), "tenant-a")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
	var resp map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &resp)
	data, _ := resp["data"].(map[string]any)
	assert.Equal(t, "bill-42", data["id"])
}

func TestManagedBillGetByID_NaoEncontradoRetorna404(t *testing.T) {
	// Arrange
	gin.SetMode(gin.TestMode)
	stub := &managedBillHandlerStub{
		getFn: func(_ context.Context, tenantID, id string) (*managed_bill.ManagedBill, error) {
			return nil, managed_bill.ErrNotFound
		},
	}
	r := gin.New()
	r.GET("/managed-bills/:id", NewManagedBillHandler(stub).GetByID)

	req := httptest.NewRequest(http.MethodGet, "/managed-bills/bill-nao-existe", nil)
	ctx := appcontext.WithTenantID(req.Context(), "tenant-a")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusNotFound, rec.Code)
}

// ─── Reconcile ───────────────────────────────────────────────────────────────

func TestManagedBillReconcile_SemBody400(t *testing.T) {
	// Arrange — reconciliation_reference ausente → 400
	gin.SetMode(gin.TestMode)
	stub := &managedBillHandlerStub{}
	r := gin.New()
	r.POST("/managed-bills/:id/reconcile", NewManagedBillHandler(stub).Reconcile)

	body, _ := json.Marshal(map[string]any{"expected_version": 2})
	req := httptest.NewRequest(http.MethodPost, "/managed-bills/bill-1/reconcile", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	ctx := appcontext.WithTenantID(req.Context(), "tenant-a")
	ctx = appcontext.WithAccountID(ctx, "admin-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

func TestManagedBillReconcile_Sucesso200(t *testing.T) {
	// Arrange
	gin.SetMode(gin.TestMode)
	stub := &managedBillHandlerStub{
		reconcileFn: func(_ context.Context, tenantID, id, actor string, ver int64, ref string, at time.Time) (*service.ManagedBillMutationResult, error) {
			return &service.ManagedBillMutationResult{
				Bill:             &managed_bill.ManagedBill{ID: id, Status: managed_bill.StatusReconciled, Version: ver + 1},
				CoverageComplete: true,
			}, nil
		},
	}
	r := gin.New()
	r.POST("/managed-bills/:id/reconcile", NewManagedBillHandler(stub).Reconcile)

	body, _ := json.Marshal(map[string]any{
		"expected_version":          3,
		"reconciliation_reference": "rec-extrato-2026-11",
	})
	req := httptest.NewRequest(http.MethodPost, "/managed-bills/bill-1/reconcile", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	ctx := appcontext.WithTenantID(req.Context(), "tenant-a")
	ctx = appcontext.WithAccountID(ctx, "admin-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}

// ─── Cancel ──────────────────────────────────────────────────────────────────

func TestManagedBillCancel_SemReasonRetorna400(t *testing.T) {
	// Arrange — reason ausente → 400
	gin.SetMode(gin.TestMode)
	stub := &managedBillHandlerStub{}
	r := gin.New()
	r.POST("/managed-bills/:id/cancel", NewManagedBillHandler(stub).Cancel)

	body, _ := json.Marshal(map[string]any{"expected_version": 1})
	req := httptest.NewRequest(http.MethodPost, "/managed-bills/bill-1/cancel", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	ctx := appcontext.WithTenantID(req.Context(), "tenant-a")
	ctx = appcontext.WithAccountID(ctx, "admin-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

func TestManagedBillCancel_SucessoRetorna200(t *testing.T) {
	// Arrange
	gin.SetMode(gin.TestMode)
	stub := &managedBillHandlerStub{
		cancelFn: func(_ context.Context, tenantID, id, actor string, ver int64, reason string) (*service.ManagedBillMutationResult, error) {
			return &service.ManagedBillMutationResult{
				Bill:             &managed_bill.ManagedBill{ID: id, Status: managed_bill.StatusCancelled, Version: ver + 1},
				CoverageComplete: false,
			}, nil
		},
	}
	r := gin.New()
	r.POST("/managed-bills/:id/cancel", NewManagedBillHandler(stub).Cancel)

	body, _ := json.Marshal(map[string]any{
		"expected_version": 1,
		"reason":           "proprietário pagará diretamente",
	})
	req := httptest.NewRequest(http.MethodPost, "/managed-bills/bill-1/cancel", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	ctx := appcontext.WithTenantID(req.Context(), "tenant-a")
	ctx = appcontext.WithAccountID(ctx, "admin-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}
