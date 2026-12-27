package handlers

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-signature/internal/domain/envelope"
)

type missingEnvelopeRepo struct {
	envelope.Repository
}

func (r *missingEnvelopeRepo) GetByContractID(_ context.Context, _, _ string) (*envelope.SignatureEnvelope, error) {
	return nil, nil
}

func TestGetByContract_OptionalQueryReturns200NullInsteadOf404(t *testing.T) {
	gin.SetMode(gin.TestMode)
	h := &EnvelopeHandler{repo: &missingEnvelopeRepo{}}
	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Request = c.Request.WithContext(pkgctx.WithTenantID(c.Request.Context(), "tenant-1"))
		c.Next()
	})
	r.GET("/envelopes/by-contract/:contractId", h.GetByContract)

	// Without optional=1 preserves 404 contract
	w404 := httptest.NewRecorder()
	req404 := httptest.NewRequest(http.MethodGet, "/envelopes/by-contract/c-missing", nil)
	r.ServeHTTP(w404, req404)
	if w404.Code != http.StatusNotFound {
		t.Fatalf("esperava 404 sem optional=1, obteve %d: %s", w404.Code, w404.Body.String())
	}

	// With optional=1 returns 200 { success: true, data: null }
	w200 := httptest.NewRecorder()
	req200 := httptest.NewRequest(http.MethodGet, "/envelopes/by-contract/c-missing?optional=1", nil)
	r.ServeHTTP(w200, req200)
	if w200.Code != http.StatusOK {
		t.Fatalf("esperava 200 com optional=1, obteve %d: %s", w200.Code, w200.Body.String())
	}
	var payload map[string]any
	if err := json.Unmarshal(w200.Body.Bytes(), &payload); err != nil {
		t.Fatalf("json inválido: %v", err)
	}
	if payload["success"] != true {
		t.Fatalf("esperava success=true, obteve %v", payload["success"])
	}
	if payload["data"] != nil {
		t.Fatalf("esperava data=null, obteve %v", payload["data"])
	}
}
