package handlers

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-financial/internal/domain/transfer"
	service "github.com/oginoino/toca/toca-financial/internal/services"
)

type conflictingTransferLifecycleRepo struct {
	item *transfer.OwnerTransfer
}

func (r *conflictingTransferLifecycleRepo) Create(_ context.Context, item *transfer.OwnerTransfer) error {
	r.item = item
	return nil
}

func (r *conflictingTransferLifecycleRepo) GetByID(_ context.Context, tenantID, id string) (*transfer.OwnerTransfer, error) {
	if r.item == nil || r.item.TenantID != tenantID || r.item.ID != id {
		return nil, nil
	}
	clone := *r.item
	clone.DeductionDetails = append([]transfer.Deduction(nil), r.item.DeductionDetails...)
	clone.History = append([]transfer.HistoryEntry(nil), r.item.History...)
	return &clone, nil
}

func (r *conflictingTransferLifecycleRepo) GetByContractMonth(context.Context, string, string, string) (*transfer.OwnerTransfer, error) {
	return nil, nil
}

func (r *conflictingTransferLifecycleRepo) Update(_ context.Context, item *transfer.OwnerTransfer) error {
	r.item = item
	return nil
}

func (r *conflictingTransferLifecycleRepo) UpdateIfVersion(context.Context, *transfer.OwnerTransfer, time.Time) (bool, error) {
	return false, nil
}

func (r *conflictingTransferLifecycleRepo) List(context.Context, string, string, string, string, string, int64, int64) ([]*transfer.OwnerTransfer, int64, error) {
	return nil, 0, nil
}

func (r *conflictingTransferLifecycleRepo) ListByOwnerLeadIDs(context.Context, string, []string, transfer.PortalListFilter) ([]*transfer.OwnerTransfer, int64, error) {
	return nil, 0, nil
}

func (r *conflictingTransferLifecycleRepo) UpdateStatus(context.Context, string, string, transfer.Status) error {
	return nil
}

func (r *conflictingTransferLifecycleRepo) Search(context.Context, string, transfer.SearchFilter) ([]*transfer.OwnerTransfer, int64, error) {
	return nil, 0, nil
}

func TestTransferLifecycleConflictMapsToHTTP409(t *testing.T) {
	gin.SetMode(gin.TestMode)
	for _, tt := range []struct {
		name   string
		path   string
		status transfer.Status
		wire   func(*gin.Engine, *TransferHandler)
	}{
		{name: "approve", path: "/transfers/transfer-conflict/approve", status: transfer.StatusPending, wire: func(router *gin.Engine, handler *TransferHandler) {
			router.POST("/transfers/:id/approve", handler.Approve)
		}},
		{name: "process", path: "/transfers/transfer-conflict/process", status: transfer.StatusApproved, wire: func(router *gin.Engine, handler *TransferHandler) {
			router.POST("/transfers/:id/process", handler.Process)
		}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			item := transfer.New("contract-conflict", "owner-conflict", "property-conflict", "tenant-conflict", "2026-08", 100, 0, 0, 0, nil, "")
			item.ID = "transfer-conflict"
			item.Status = tt.status
			repo := &conflictingTransferLifecycleRepo{item: item}
			handler := NewTransferHandler(service.NewTransferService(repo))
			router := gin.New()
			router.Use(func(c *gin.Context) {
				ctx := pkgcontext.WithTenantID(c.Request.Context(), item.TenantID)
				c.Request = c.Request.WithContext(ctx)
				c.Next()
			})
			tt.wire(router, handler)

			responseRecorder := httptest.NewRecorder()
			request := httptest.NewRequest(http.MethodPost, tt.path, nil)
			router.ServeHTTP(responseRecorder, request)

			if responseRecorder.Code != http.StatusConflict {
				t.Fatalf("status=%d body=%s, want 409", responseRecorder.Code, responseRecorder.Body.String())
			}
		})
	}
}
