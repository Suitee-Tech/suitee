package handlers

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	appctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-calendar/internal/models/appointment"
	"github.com/oginoino/toca/toca-calendar/internal/services"
)

type wave4CalRepo struct {
	appointment.Repository
	listCtxTenants   []string
	getCtxTenants    []string
	deleteCtxTenants []string
	appt             *appointment.Appointment
}

func (r *wave4CalRepo) GetByID(ctx context.Context, id string) (*appointment.Appointment, error) {
	tid, _ := appctx.GetTenantID(ctx)
	r.getCtxTenants = append(r.getCtxTenants, tid)
	if r.appt != nil && r.appt.ID == id {
		return r.appt, nil
	}
	return nil, services.ErrNotFound
}

func (r *wave4CalRepo) Delete(ctx context.Context, tenantID, id string) error {
	tid, _ := appctx.GetTenantID(ctx)
	r.deleteCtxTenants = append(r.deleteCtxTenants, tid)
	return nil
}

func (r *wave4CalRepo) List(ctx context.Context, tenantID string, filters appointment.ListFilters) ([]*appointment.Appointment, int64, error) {
	tid, _ := appctx.GetTenantID(ctx)
	r.listCtxTenants = append(r.listCtxTenants, tid)
	return nil, 0, nil
}

func TestWave4InternalDeleteAndListByDealPropagateTenantCtx(t *testing.T) {
	gin.SetMode(gin.TestMode)
	repo := &wave4CalRepo{
		appt: &appointment.Appointment{ID: "appt-del-1", TenantID: "tenant-x"},
	}
	svc := services.NewAppointmentService(repo, nil)
	h := NewAppointmentHandler(svc)

	r := gin.New()
	r.Use(internalServiceIdentity("tenant-x"))
	r.GET("/deals/:id/appointments", h.ListByDeal)
	r.DELETE("/appointments/:id", h.InternalDelete)

	req := httptest.NewRequest(http.MethodGet, "/deals/deal-1/appointments?tenant_id=tenant-x", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("ListByDeal status=%d body=%s", w.Code, w.Body.String())
	}
	if len(repo.listCtxTenants) == 0 || repo.listCtxTenants[0] != "tenant-x" {
		t.Fatalf("ListByDeal did not propagate WithTenantID in ctx: %v", repo.listCtxTenants)
	}

	reqDel := httptest.NewRequest(http.MethodDelete, "/appointments/appt-del-1?tenant_id=tenant-x", nil)
	wDel := httptest.NewRecorder()
	r.ServeHTTP(wDel, reqDel)
	if wDel.Code != http.StatusOK {
		t.Fatalf("InternalDelete status=%d body=%s", wDel.Code, wDel.Body.String())
	}
	if len(repo.getCtxTenants) == 0 || repo.getCtxTenants[0] != "tenant-x" || len(repo.deleteCtxTenants) == 0 || repo.deleteCtxTenants[0] != "tenant-x" {
		t.Fatalf("InternalDelete did not propagate WithTenantID in ctx: get=%v del=%v", repo.getCtxTenants, repo.deleteCtxTenants)
	}
}
