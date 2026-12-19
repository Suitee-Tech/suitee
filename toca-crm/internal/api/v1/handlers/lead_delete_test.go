package handlers

import (
	"context"
	"database/sql"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgconn"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
	"github.com/oginoino/toca/toca-crm/internal/service"
)

type deleteLeadStubRepo struct {
	lead.Repository
	existing  *lead.Lead
	deleteErr error
	deletedID string
}

func (r *deleteLeadStubRepo) GetByID(_ context.Context, tenantID, id string) (*lead.Lead, error) {
	if r.existing != nil && r.existing.TenantID == tenantID && r.existing.ID == id {
		return r.existing, nil
	}
	return nil, fmt.Errorf("lead not found: %w", sql.ErrNoRows)
}

func (r *deleteLeadStubRepo) Delete(_ context.Context, _, id string) error {
	if r.deleteErr != nil {
		return r.deleteErr
	}
	r.deletedID = id
	return nil
}

func TestLeadHandler_Delete(t *testing.T) {
	gin.SetMode(gin.TestMode)

	run := func(repo *deleteLeadStubRepo, tenantID, leadID string) *httptest.ResponseRecorder {
		svc := service.NewLeadService(repo, nil, nil, nil, nil, nil)
		h := NewLeadHandler(svc, nil, nil)
		r := gin.New()
		r.DELETE("/api/v1/leads/:id", func(c *gin.Context) {
			if tenantID != "" {
				c.Request = c.Request.WithContext(pkgcontext.WithTenantID(c.Request.Context(), tenantID))
			}
			h.Delete(c)
		})
		req := httptest.NewRequest(http.MethodDelete, "/api/v1/leads/"+leadID, nil)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		return w
	}

	// 1. Sucesso (soft-delete)
	repo := &deleteLeadStubRepo{existing: &lead.Lead{ID: "lead-dup", TenantID: "t-1", Name: "Contato Exemplo"}}
	if w := run(repo, "t-1", "lead-dup"); w.Code != http.StatusOK || repo.deletedID != "lead-dup" {
		t.Fatalf("expected 200 and deletedID=lead-dup, got status=%d deletedID=%q body=%s", w.Code, repo.deletedID, w.Body.String())
	}

	// 2. Lead inexistente / outro tenant → 404
	notFoundRepo := &deleteLeadStubRepo{deleteErr: fmt.Errorf("lead not found: %w", sql.ErrNoRows)}
	if w := run(notFoundRepo, "t-1", "lead-missing"); w.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got status=%d body=%s", w.Code, w.Body.String())
	}

	// 3. Lead com negócio ativo (trigger SQLSTATE 23503) → 409 Conflict
	fkRepo := &deleteLeadStubRepo{deleteErr: &pgconn.PgError{Code: "23503", Message: "cannot soft-delete lead lead-busy: referenced by active deal d1"}}
	if w := run(fkRepo, "t-1", "lead-busy"); w.Code != http.StatusConflict {
		t.Fatalf("expected 409 on active deal trigger, got status=%d body=%s", w.Code, w.Body.String())
	}
}
