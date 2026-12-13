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
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	service "github.com/oginoino/toca/toca-deal/internal/services"
)

type portalFilterTestRepo struct {
	fakeDealRepo
}

func (r *portalFilterTestRepo) FindBySignerIdentity(_ context.Context, _, _ string) ([]*deal.Deal, error) {
	if r.d == nil {
		return nil, nil
	}
	clone := *r.d
	return []*deal.Deal{&clone}, nil
}

func (r *portalFilterTestRepo) GetByID(_ context.Context, _, _ string) (*deal.Deal, error) {
	if r.d == nil {
		return nil, nil
	}
	clone := *r.d
	return &clone, nil
}

func (r *portalFilterTestRepo) Update(_ context.Context, d *deal.Deal) error {
	r.d = d
	return nil
}

func (r *portalFilterTestRepo) UpdateIfUnchanged(_ context.Context, d *deal.Deal, _ time.Time) error {
	r.d = d
	return nil
}

func TestFilterDealForPortalCaller_HidesUnrelatedPartiesPII(t *testing.T) {
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodPost, "/client-portal/deals/deal-1/favorites", nil)
	ctx := pkgcontext.WithAccountID(req.Context(), "acc-buyer")
	ctx = pkgcontext.WithUserEmail(ctx, "buyer@example.com")
	c.Request = req.WithContext(ctx)

	d := &deal.Deal{
		ID:       "deal-1",
		TenantID: "tenant-1",
		Type:     deal.TypeSale,
		Parties: []deal.Party{
			{ID: "p-buyer", AccountID: "acc-buyer", Email: "buyer@example.com", Role: deal.PartyRoleBuyer, IsPrimary: true},
			{ID: "p-owner", AccountID: "acc-owner", Email: "owner@example.com", Role: deal.PartyRoleOwner, IsPrimary: true},
			{ID: "p-spouse", AccountID: "acc-spouse", Email: "secret-spouse@example.com", Role: deal.PartyRoleSpouse},
			{ID: "p-witness", AccountID: "acc-witness", Email: "secret-witness@example.com", Role: deal.PartyRoleWitness},
		},
	}

	filtered := filterDealForPortalCaller(c, d)
	if filtered == nil {
		t.Fatal("expected non-nil filtered deal")
	}
	for _, p := range filtered.Parties {
		if p.ID == "p-spouse" || p.ID == "p-witness" {
			t.Fatalf("unrelated party PII leaked in portal mutation response: %+v", p)
		}
	}
	if len(filtered.Parties) != 2 {
		t.Fatalf("expected 2 allowed parties (buyer + primary owner), got %d", len(filtered.Parties))
	}
}

func TestPortalMutationHandler_AddMyDealFavoriteFiltersParties(t *testing.T) {
	gin.SetMode(gin.TestMode)
	stored := &deal.Deal{
		ID:       "deal-fav-1",
		TenantID: "tenant-1",
		Type:     deal.TypeSale,
		Parties: []deal.Party{
			{ID: "p-buyer", AccountID: "acc-buyer", Email: "buyer@example.com", Role: deal.PartyRoleBuyer, IsPrimary: true},
			{ID: "p-owner", AccountID: "acc-owner", Email: "owner@example.com", Role: deal.PartyRoleOwner, IsPrimary: true},
			{ID: "p-witness", AccountID: "acc-witness", Email: "witness@example.com", Role: deal.PartyRoleWitness},
		},
	}
	repo := &portalFilterTestRepo{fakeDealRepo: fakeDealRepo{d: stored}}
	svc := service.NewDealService(repo, nil, nil, nil, nil)
	h := NewDealHandler(svc)

	r := gin.New()
	r.POST("/client-portal/deals/:id/favorites", func(c *gin.Context) {
		ctx := pkgcontext.WithAccountID(c.Request.Context(), "acc-buyer")
		ctx = pkgcontext.WithUserEmail(ctx, "buyer@example.com")
		c.Request = c.Request.WithContext(ctx)
		h.AddMyDealFavorite(c)
	})

	req := httptest.NewRequest(http.MethodPost, "/client-portal/deals/deal-fav-1/favorites", bytes.NewBufferString(`{"property_id":"prop-1"}`))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200 (body=%s)", w.Code, w.Body.String())
	}
	var env struct {
		Data deal.Deal `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &env); err != nil {
		t.Fatalf("unmarshal response: %v", err)
	}
	for _, p := range env.Data.Parties {
		if p.ID == "p-witness" {
			t.Fatalf("witness PII leaked via AddMyDealFavorite JSON response: %+v", p)
		}
	}
}
