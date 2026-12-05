package handlers

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental"
	"github.com/oginoino/toca/toca-financial/internal/domain/transfer"
	repository "github.com/oginoino/toca/toca-financial/internal/repositories"
	service "github.com/oginoino/toca/toca-financial/internal/services"
)

type fakeMultiAgencyCrossRepo struct {
	scopes []repository.PortalLeadScope
}

func (f *fakeMultiAgencyCrossRepo) LeadIDsForAccount(_ context.Context, tenantID, _ string) ([]string, error) {
	for _, sc := range f.scopes {
		if sc.TenantID == tenantID {
			return sc.LeadIDs, nil
		}
	}
	return nil, nil
}

func (f *fakeMultiAgencyCrossRepo) PropertyOwnerTenant(_ context.Context, _ string) (string, error) {
	return "", nil
}

func (f *fakeMultiAgencyCrossRepo) ActivePartnershipBetween(_ context.Context, _, _ string) (*repository.PartnershipFinancials, error) {
	return nil, nil
}

func (f *fakeMultiAgencyCrossRepo) LeadScopesForAccount(_ context.Context, _, _ string) ([]repository.PortalLeadScope, error) {
	return f.scopes, nil
}

type fakePortalRentalRepo struct {
	rental.Repository
	byTenant map[string][]*rental.Rental
}

func (f *fakePortalRentalRepo) Create(context.Context, *rental.Rental) error { return nil }
func (f *fakePortalRentalRepo) GetByID(context.Context, string, string) (*rental.Rental, error) {
	return nil, nil
}
func (f *fakePortalRentalRepo) GetByContractID(context.Context, string, string) (*rental.Rental, error) {
	return nil, nil
}
func (f *fakePortalRentalRepo) Update(context.Context, *rental.Rental) error { return nil }
func (f *fakePortalRentalRepo) UpdateIfUnchanged(context.Context, *rental.Rental, time.Time) error {
	return nil
}
func (f *fakePortalRentalRepo) ListByLeadID(context.Context, string, string, rental.LeadRole) ([]*rental.Rental, error) {
	return nil, nil
}
func (f *fakePortalRentalRepo) ListByPropertyID(context.Context, string, string) ([]*rental.Rental, error) {
	return nil, nil
}
func (f *fakePortalRentalRepo) ListForLeadIDs(_ context.Context, tenantID string, _ []string) ([]*rental.Rental, error) {
	return f.byTenant[tenantID], nil
}

type fakePortalTransferRepo struct {
	transfer.RepositoryInterface
	byTenant map[string][]*transfer.OwnerTransfer
}

func (f *fakePortalTransferRepo) Create(context.Context, *transfer.OwnerTransfer) error { return nil }
func (f *fakePortalTransferRepo) GetByID(_ context.Context, tenantID, id string) (*transfer.OwnerTransfer, error) {
	for _, item := range f.byTenant[tenantID] {
		if item.ID == id {
			return item, nil
		}
	}
	return nil, nil
}
func (f *fakePortalTransferRepo) ListByContractID(context.Context, string, string) ([]*transfer.OwnerTransfer, error) {
	return nil, nil
}
func (f *fakePortalTransferRepo) ListByStatus(context.Context, string, string, int64, int64) ([]*transfer.OwnerTransfer, int64, error) {
	return nil, 0, nil
}
func (f *fakePortalTransferRepo) ListByOwnerLeadIDs(_ context.Context, tenantID string, leadIDs []string, _ transfer.PortalListFilter) ([]*transfer.OwnerTransfer, int64, error) {
	leadSet := map[string]bool{}
	for _, l := range leadIDs {
		leadSet[l] = true
	}
	var out []*transfer.OwnerTransfer
	for _, item := range f.byTenant[tenantID] {
		if leadSet[item.OwnerID] {
			out = append(out, item)
		}
	}
	return out, int64(len(out)), nil
}
func (f *fakePortalTransferRepo) Update(context.Context, *transfer.OwnerTransfer) error { return nil }
func (f *fakePortalTransferRepo) UpdateIfUnchanged(context.Context, *transfer.OwnerTransfer, time.Time) error {
	return nil
}
func (f *fakePortalTransferRepo) HasTransferForCharge(context.Context, string, string) (bool, error) {
	return false, nil
}

func TestResolvePortalScopesAndMultiAgencyAggregation(t *testing.T) {
	gin.SetMode(gin.TestMode)

	crossRepo := &fakeMultiAgencyCrossRepo{
		scopes: []repository.PortalLeadScope{
			{TenantID: "tenant-b", LeadIDs: []string{"lead-b1"}},
			{TenantID: "tenant-a", LeadIDs: []string{"lead-a1"}},
		},
	}

	rentalRepo := &fakePortalRentalRepo{
		byTenant: map[string][]*rental.Rental{
			"tenant-a": {{ID: "ren-a", TenantID: "tenant-a", TenantLeadID: "lead-a1"}},
			"tenant-b": {{ID: "ren-b", TenantID: "tenant-b", OwnerLeadID: "lead-b1"}},
		},
	}
	transferRepo := &fakePortalTransferRepo{
		byTenant: map[string][]*transfer.OwnerTransfer{
			"tenant-a": {{ID: "tr-a", TenantID: "tenant-a", OwnerID: "lead-a1", CreatedAt: time.Now().Add(-time.Hour)}},
			"tenant-b": {{ID: "tr-b", TenantID: "tenant-b", OwnerID: "lead-b1", CreatedAt: time.Now()}},
		},
	}

	rentalH := NewPortalRentalHandler(service.NewRentalService(rentalRepo, nil), crossRepo)
	transferH := NewPortalTransferHandler(service.NewTransferService(transferRepo), crossRepo)

	buildRouter := func(accountID, tokenTenant string) *gin.Engine {
		r := gin.New()
		r.Use(func(c *gin.Context) {
			ctx := pkgcontext.WithAccountID(c.Request.Context(), accountID)
			ctx = pkgcontext.WithTenantID(ctx, tokenTenant)
			ctx = withPortalScopes(ctx, sortPortalScopes(crossRepo.scopes))
			// Emulate requested ?tenant_id= filtering performed by portalServiceContext
			if reqT := strings.TrimSpace(c.Query("tenant_id")); reqT != "" && reqT != tokenTenant {
				var matched *repository.PortalLeadScope
				for _, sc := range crossRepo.scopes {
					if sc.TenantID == reqT {
						copySc := sc
						matched = &copySc
						break
					}
				}
				if matched == nil {
					c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "forbidden tenant scope"})
					return
				}
				ctx = withPortalScopes(pkgcontext.WithTenantID(ctx, matched.TenantID), []repository.PortalLeadScope{*matched})
			}
			c.Request = c.Request.WithContext(ctx)
			c.Next()
		})
		r.GET("/rentals", rentalH.ListMine)
		r.GET("/transfers", transferH.ListMine)
		r.GET("/transfers/:id", transferH.GetMine)
		return r
	}

	r := buildRouter("acct-1", "acct-1")

	t.Run("aggregates rentals across multiple authorized agencies in deterministic order", func(t *testing.T) {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/rentals", nil))
		if w.Code != http.StatusOK {
			t.Fatalf("status = %d body=%s", w.Code, w.Body.String())
		}
		var env struct {
			Data []PortalRentalDTO `json:"data"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &env); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		if len(env.Data) != 2 || env.Data[0].Rental.ID != "ren-a" || env.Data[1].Rental.ID != "ren-b" {
			t.Fatalf("unexpected rentals: %+v", env.Data)
		}
	})

	t.Run("aggregates and paginates transfers across agencies and resolves detail across second agency", func(t *testing.T) {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/transfers?limit=10&offset=-5", nil))
		if w.Code != http.StatusOK {
			t.Fatalf("status = %d body=%s", w.Code, w.Body.String())
		}
		if !strings.Contains(w.Body.String(), "tr-a") || !strings.Contains(w.Body.String(), "tr-b") {
			t.Fatalf("expected both transfers in body: %s", w.Body.String())
		}

		wDetail := httptest.NewRecorder()
		r.ServeHTTP(wDetail, httptest.NewRequest(http.MethodGet, "/transfers/tr-b", nil))
		if wDetail.Code != http.StatusOK || !strings.Contains(wDetail.Body.String(), "tr-b") {
			t.Fatalf("expected detail for second agency transfer: %d %s", wDetail.Code, wDetail.Body.String())
		}
	})

	t.Run("filters to requested authorized tenant and rejects foreign tenant", func(t *testing.T) {
		wOK := httptest.NewRecorder()
		r.ServeHTTP(wOK, httptest.NewRequest(http.MethodGet, "/rentals?tenant_id=tenant-b", nil))
		if wOK.Code != http.StatusOK || strings.Contains(wOK.Body.String(), "ren-a") || !strings.Contains(wOK.Body.String(), "ren-b") {
			t.Fatalf("tenant filter failed: %d %s", wOK.Code, wOK.Body.String())
		}

		wForbidden := httptest.NewRecorder()
		r.ServeHTTP(wForbidden, httptest.NewRequest(http.MethodGet, "/rentals?tenant_id=tenant-victim", nil))
		if wForbidden.Code != http.StatusForbidden {
			t.Fatalf("expected 403 for foreign tenant, got %d %s", wForbidden.Code, wForbidden.Body.String())
		}
	})
}

var _ = (*charge.Charge)(nil)

func TestPortalTransferListMineDeepPaginationAndMergeCap(t *testing.T) {
	gin.SetMode(gin.TestMode)

	crossRepo := &fakeMultiAgencyCrossRepo{
		scopes: []repository.PortalLeadScope{
			{TenantID: "tenant-a", LeadIDs: []string{"lead-a"}},
			{TenantID: "tenant-b", LeadIDs: []string{"lead-b"}},
		},
	}

	baseTime := time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)
	byTenant := map[string][]*transfer.OwnerTransfer{
		"tenant-a": make([]*transfer.OwnerTransfer, 0, 65),
		"tenant-b": make([]*transfer.OwnerTransfer, 0, 65),
	}
	for i := 0; i < 65; i++ {
		byTenant["tenant-a"] = append(byTenant["tenant-a"], &transfer.OwnerTransfer{
			ID:        fmt.Sprintf("tr-a-%03d", i),
			TenantID:  "tenant-a",
			OwnerID:   "lead-a",
			CreatedAt: baseTime.Add(-time.Duration(i*2) * time.Minute),
		})
		byTenant["tenant-b"] = append(byTenant["tenant-b"], &transfer.OwnerTransfer{
			ID:        fmt.Sprintf("tr-b-%03d", i),
			TenantID:  "tenant-b",
			OwnerID:   "lead-b",
			CreatedAt: baseTime.Add(-time.Duration(i*2+1) * time.Minute),
		})
	}

	transferRepo := &fakePortalTransferRepo{byTenant: byTenant}
	transferH := NewPortalTransferHandler(service.NewTransferService(transferRepo), crossRepo)

	r := gin.New()
	r.Use(func(c *gin.Context) {
		ctx := pkgcontext.WithAccountID(c.Request.Context(), "acct-1")
		ctx = pkgcontext.WithTenantID(ctx, "acct-1")
		ctx = withPortalScopes(ctx, sortPortalScopes(crossRepo.scopes))
		c.Request = c.Request.WithContext(ctx)
		c.Next()
	})
	r.GET("/transfers", transferH.ListMine)

	t.Run("paginates beyond 100 merged records across two agencies", func(t *testing.T) {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/transfers?offset=100&limit=20", nil))
		if w.Code != http.StatusOK {
			t.Fatalf("status = %d body=%s", w.Code, w.Body.String())
		}
		var env struct {
			Data []struct {
				ID string `json:"id"`
			} `json:"data"`
			Meta struct {
				Total int64 `json:"total"`
			} `json:"meta"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &env); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		if len(env.Data) != 20 || env.Meta.Total != 130 {
			t.Fatalf("expected 20 rows and total=130, got len=%d total=%d", len(env.Data), env.Meta.Total)
		}
		if env.Data[0].ID != "tr-a-050" {
			t.Fatalf("expected first merged item at offset 100 to be tr-a-050, got %s", env.Data[0].ID)
		}
	})

	t.Run("rejects offset+limit exceeding maxPortalMergeWindow", func(t *testing.T) {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/transfers?offset=950&limit=100", nil))
		if w.Code != http.StatusBadRequest {
			t.Fatalf("expected 400 for window > 1000, got %d body=%s", w.Code, w.Body.String())
		}
	})
}
