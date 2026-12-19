package clients

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
)

func TestCrmClient_CreateLead_ConflictReturnsDataWithoutExtraGet(t *testing.T) {
	var getCalls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.Method == http.MethodGet {
			getCalls.Add(1)
			w.WriteHeader(http.StatusNotFound)
			return
		}
		if r.Method == http.MethodPost {
			w.WriteHeader(http.StatusConflict)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"success": false,
				"error":   "duplicate",
				"data": LeadDTO{
					ID:    "lead-existing-409",
					Name:  "Contato Exemplo",
					Phone: "+5511900000001",
				},
			})
		}
	}))
	defer srv.Close()

	t.Setenv("CRM_SERVICE_URL", srv.URL)
	t.Setenv("INTERNAL_API_KEY", "test-key")
	cl := NewCrmClient()

	got, err := cl.CreateLead(context.Background(), CreateLeadRequest{
		Name:     "Contato Exemplo",
		Phone:    "5511900000001",
		Source:   "WHATSAPP",
		TenantID: "tenant-1",
	})
	if err != nil {
		t.Fatalf("CreateLead returned unexpected error: %v", err)
	}
	if got == nil || got.ID != "lead-existing-409" {
		t.Fatalf("expected existing lead from 409 payload, got %+v", got)
	}
	if getCalls.Load() != 0 {
		t.Fatalf("expected 0 fallback GET calls when 409 includes data.id, got %d", getCalls.Load())
	}
}
