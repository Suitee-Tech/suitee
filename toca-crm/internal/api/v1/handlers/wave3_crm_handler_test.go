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
	pkgAuth "github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/toca-crm/internal/domain/broker"
	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
	"github.com/oginoino/toca/toca-crm/internal/service"
)

type wave3ServiceLeadRepo struct {
	internalLeadRepo
	getByPhoneServiceCalls int
	patchServiceCalls      int
	lastPatchUpdates       map[string]interface{}
}

func (r *wave3ServiceLeadRepo) GetByPhoneService(ctx context.Context, tenantID, phone string) (*lead.Lead, error) {
	r.getByPhoneServiceCalls++
	if r.getByPhoneFunc != nil {
		return r.getByPhoneFunc(ctx, tenantID, phone)
	}
	return nil, nil
}

func (r *wave3ServiceLeadRepo) PatchService(ctx context.Context, leadID, tenantID string, expected *lead.LeadExpectedVersion, updates map[string]interface{}) (*lead.Lead, bool, error) {
	r.patchServiceCalls++
	r.lastPatchUpdates = updates
	if r.patchFunc != nil {
		return r.patchFunc(ctx, leadID, tenantID, expected, updates)
	}
	return &lead.Lead{ID: leadID, TenantID: tenantID}, true, nil
}

type wave3ServiceBrokerRepo struct {
	broker.Repository
	getByIDServiceCalls int
	out                 *broker.Broker
}

func (r *wave3ServiceBrokerRepo) GetByID(_ context.Context, _, _ string) (*broker.Broker, error) {
	return nil, context.DeadlineExceeded
}

func (r *wave3ServiceBrokerRepo) GetByIDService(_ context.Context, _, _ string) (*broker.Broker, error) {
	r.getByIDServiceCalls++
	return r.out, nil
}

func TestInternalRoutes_AcceptXTenantIdHeaderAndUseServicePool(t *testing.T) {
	gin.SetMode(gin.TestMode)

	leadObj := &lead.Lead{
		ID:       "lead-xtenant-1",
		TenantID: "tenant-hdr-1",
		Name:     "Maria Teste",
		Phone:    "+5511999998888",
		Status:   lead.LeadStatusNew,
	}
	repo := &wave3ServiceLeadRepo{
		internalLeadRepo: internalLeadRepo{
			getByPhoneFunc: func(_ context.Context, tenantID, phone string) (*lead.Lead, error) {
				if tenantID != "tenant-hdr-1" {
					return nil, nil
				}
				return leadObj, nil
			},
			getByIDForTenantSvcFunc: func(_ context.Context, tenantID, id string) (*lead.Lead, error) {
				if tenantID != "tenant-hdr-1" || id != leadObj.ID {
					return nil, nil
				}
				clone := *leadObj
				return &clone, nil
			},
			patchFunc: func(_ context.Context, leadID, tenantID string, _ *lead.LeadExpectedVersion, updates map[string]interface{}) (*lead.Lead, bool, error) {
				clone := *leadObj
				clone.Status = lead.LeadStatusContacted
				return &clone, true, nil
			},
		},
	}

	svc := service.NewLeadService(repo, nil, nil, nil, nil, nil)
	internalH := NewLeadInternalHandler(svc, nil)
	leadH := NewLeadHandler(svc, nil, nil)

	bRepo := &wave3ServiceBrokerRepo{
		out: &broker.Broker{ID: "brk-1", TenantID: "tenant-hdr-1", Name: "Corretor Teste"},
	}
	brokerH := NewBrokerHandler(bRepo)

	r := gin.New()
	authMW := func(c *gin.Context) {
		c.Set(pkgAuth.CtxInternalAuthKind, pkgAuth.InternalAuthService)
		c.Set(pkgAuth.CtxInternalAllowedScope, []string{"tenant-hdr-1"})
		c.Next()
	}
	r.GET("/internal/leads", authMW, internalH.FindByPhoneInternal)
	r.GET("/internal/leads/:id", authMW, leadH.GetByIDInternal)
	r.PATCH("/internal/leads/:id/status", authMW, internalH.UpdateStatusInternal)
	r.GET("/internal/brokers/:id", authMW, brokerH.GetByIDInternal)

	// 1. FindByPhoneInternal via X-Tenant-Id header (no ?tenant_id=)
	w1 := httptest.NewRecorder()
	req1 := httptest.NewRequest(http.MethodGet, "/internal/leads?phone=%2B5511999998888", nil)
	req1.Header.Set("X-Tenant-Id", "tenant-hdr-1")
	r.ServeHTTP(w1, req1)
	if w1.Code != http.StatusOK || repo.getByPhoneServiceCalls != 1 {
		t.Fatalf("FindByPhoneInternal = (%d, serviceCalls=%d, body=%s), want (200, 1)", w1.Code, repo.getByPhoneServiceCalls, w1.Body.String())
	}

	// 2. GetByIDInternal via X-Tenant-Id header
	w2 := httptest.NewRecorder()
	req2 := httptest.NewRequest(http.MethodGet, "/internal/leads/"+leadObj.ID, nil)
	req2.Header.Set("X-Tenant-Id", "tenant-hdr-1")
	r.ServeHTTP(w2, req2)
	if w2.Code != http.StatusOK {
		t.Fatalf("GetByIDInternal = %d (%s), want 200", w2.Code, w2.Body.String())
	}

	// 3. BrokerHandler.GetByIDInternal via X-Tenant-Id header + GetByIDService
	w3 := httptest.NewRecorder()
	req3 := httptest.NewRequest(http.MethodGet, "/internal/brokers/brk-1", nil)
	req3.Header.Set("X-Tenant-Id", "tenant-hdr-1")
	r.ServeHTTP(w3, req3)
	if w3.Code != http.StatusOK || bRepo.getByIDServiceCalls != 1 {
		t.Fatalf("Broker.GetByIDInternal = (%d, svcCalls=%d, body=%s), want (200, 1)", w3.Code, bRepo.getByIDServiceCalls, w3.Body.String())
	}

	// 4. UpdateStatusInternal via X-Tenant-Id rejects unknown enum, accepts CONTACTED & sets FirstContactAt
	wBad := httptest.NewRecorder()
	reqBad := httptest.NewRequest(http.MethodPatch, "/internal/leads/"+leadObj.ID+"/status", bytes.NewBufferString(`{"status":"INVALID_STAGE"}`))
	reqBad.Header.Set("X-Tenant-Id", "tenant-hdr-1")
	reqBad.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(wBad, reqBad)
	if wBad.Code != http.StatusBadRequest {
		t.Fatalf("invalid status = %d, want 400", wBad.Code)
	}

	body, _ := json.Marshal(map[string]string{"status": "CONTACTED"})
	w4 := httptest.NewRecorder()
	req4 := httptest.NewRequest(http.MethodPatch, "/internal/leads/"+leadObj.ID+"/status", bytes.NewReader(body))
	req4.Header.Set("X-Tenant-Id", "tenant-hdr-1")
	req4.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(w4, req4)
	if w4.Code != http.StatusOK || repo.patchServiceCalls != 1 {
		t.Fatalf("UpdateStatusInternal = (%d, patchSvcCalls=%d, body=%s), want (200, 1)", w4.Code, repo.patchServiceCalls, w4.Body.String())
	}
	fc, ok := repo.lastPatchUpdates["FirstContactAt"].(time.Time)
	if !ok || fc.IsZero() {
		t.Fatalf("expected non-zero FirstContactAt in PatchService updates, got %#v", repo.lastPatchUpdates)
	}
}

func TestMaskPhoneForLog(t *testing.T) {
	if got := maskPhoneForLog("+5511999998888"); got != "**********8888" {
		t.Fatalf("maskPhoneForLog() = %q, want **********8888", got)
	}
	if got := maskPhoneForLog("1234"); got != "****" {
		t.Fatalf("maskPhoneForLog(short) = %q, want ****", got)
	}
}

func TestCanReadLead_CrossTenantDenied(t *testing.T) {
	c := leadReadCtx("gestor-1", "gestor", elevatedProvider)
	foreignTenantLead := &lead.Lead{ID: "l-1", TenantID: "tenant-OTHER", AssignedBrokerID: "corretor-1"}
	if canReadLead(c, foreignTenantLead, elevatedProvider) {
		t.Fatal("canReadLead must reject lead from another tenant even for elevated roles")
	}
}
