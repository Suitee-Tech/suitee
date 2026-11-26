package handlers

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/stretchr/testify/assert"
)

// ─── Testes de ListInternalCharges ───────────────────────────────────────────

func TestListInternalCharges_SemCredencialInterna(t *testing.T) {
	// Arrange — auth.ResolveTenantForInternalRequest verifica JWT interno
	// sem credencial → ErrInternalTenantRequired → 400
	repo := &mockChargeRepo{charges: make(map[string]*charge.Charge)}
	r := setupChargeExtendedRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/deals/deal-1/charges/internal", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — sem credencial interna → 400 (ErrInternalTenantRequired) ou 401
	assert.True(t, rec.Code == http.StatusBadRequest || rec.Code == http.StatusUnauthorized,
		"esperava 400 ou 401, obteve %d: %s", rec.Code, rec.Body.String())
}
