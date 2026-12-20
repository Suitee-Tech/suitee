package handlers

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
)

func TestPaymentGatewayStatusAndAudit_TenantIsolation(t *testing.T) {
	gin.SetMode(gin.TestMode)
	auditMu.Lock()
	orig := auditLog
	auditLog = []WebhookAuditEntry{
		{ID: "1", TenantID: "tenant-a", ReceivedAt: time.Now().UTC(), Status: "processed", ChargeID: "ch-a"},
		{ID: "2", TenantID: "tenant-b", ReceivedAt: time.Now().UTC(), Status: "error", ChargeID: "ch-b"},
		{ID: "3", TenantID: "", ReceivedAt: time.Now().UTC(), Status: "signature_invalid"},
	}
	auditMu.Unlock()
	t.Cleanup(func() {
		auditMu.Lock()
		auditLog = orig
		auditMu.Unlock()
	})

	h := &PaymentGatewayStatusHandler{}
	r := gin.New()
	r.GET("/status", func(c *gin.Context) {
		if tid := c.GetHeader("X-Test-Tenant"); tid != "" {
			c.Request = c.Request.WithContext(pkgcontext.WithTenantID(c.Request.Context(), tid))
		}
		h.Status(c)
	})
	r.GET("/audit", func(c *gin.Context) {
		if tid := c.GetHeader("X-Test-Tenant"); tid != "" {
			c.Request = c.Request.WithContext(pkgcontext.WithTenantID(c.Request.Context(), tid))
		}
		h.Audit(c)
	})

	// Audit for tenant-a must return only tenant-a event.
	req := httptest.NewRequest(http.MethodGet, "/audit", nil)
	req.Header.Set("X-Test-Tenant", "tenant-a")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	var auditResp struct {
		Data struct {
			Total  int                 `json:"total"`
			Events []WebhookAuditEntry `json:"events"`
		} `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &auditResp); err != nil {
		t.Fatalf("decode audit: %v", err)
	}
	if auditResp.Data.Total != 1 || auditResp.Data.Events[0].ChargeID != "ch-a" {
		t.Fatalf("expected only tenant-a audit event, got %+v", auditResp.Data)
	}

	// Status for tenant-a must ignore newer tenant-b and tenantless events.
	req = httptest.NewRequest(http.MethodGet, "/status", nil)
	req.Header.Set("X-Test-Tenant", "tenant-a")
	w = httptest.NewRecorder()
	r.ServeHTTP(w, req)
	var statusResp GatewayStatusResponse
	if err := json.Unmarshal(w.Body.Bytes(), &statusResp); err != nil {
		t.Fatalf("decode status: %v", err)
	}
	if statusResp.LastWebhookStatus != "processed" {
		t.Fatalf("expected tenant-a last webhook status processed, got %q", statusResp.LastWebhookStatus)
	}
}
