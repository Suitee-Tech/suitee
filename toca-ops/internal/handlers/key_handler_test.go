package handlers_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	appCtx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-ops/internal/handlers"
	"github.com/oginoino/toca/toca-ops/internal/models/inspection"
	"github.com/oginoino/toca/toca-ops/internal/models/key"
	"github.com/oginoino/toca/toca-ops/internal/services"
	"github.com/stretchr/testify/require"
)

type staticOpsPermProvider struct {
	perms map[string]bool
}

func (s staticOpsPermProvider) GetRolesMap(_ context.Context, _, perm string) (map[string]bool, error) {
	if s.perms[perm] {
		return map[string]bool{"gestor": true}, nil
	}
	return map[string]bool{}, nil
}

type memoryOpsKeyRepo struct {
	items map[string]*key.Key
}

func (r *memoryOpsKeyRepo) Create(_ context.Context, k *key.Key) error {
	cp := *k
	r.items[k.ID] = &cp
	return nil
}
func (r *memoryOpsKeyRepo) GetByID(_ context.Context, tenantID, id string) (*key.Key, error) {
	k, ok := r.items[id]
	if !ok || k.TenantID != tenantID {
		return nil, nil
	}
	cp := *k
	return &cp, nil
}
func (r *memoryOpsKeyRepo) Update(_ context.Context, k *key.Key) error {
	cp := *k
	r.items[k.ID] = &cp
	return nil
}
func (r *memoryOpsKeyRepo) Delete(_ context.Context, _, id string) error {
	delete(r.items, id)
	return nil
}
func (r *memoryOpsKeyRepo) List(_ context.Context, tenantID, _, _ string, _, _ int64) ([]*key.Key, int64, error) {
	out := make([]*key.Key, 0)
	for _, k := range r.items {
		if k.TenantID == tenantID {
			cp := *k
			out = append(out, &cp)
		}
	}
	return out, int64(len(out)), nil
}

func withOpsTenant(tenantID, accountID string) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx := appCtx.WithTenantID(c.Request.Context(), tenantID)
		ctx = appCtx.WithAccountID(ctx, accountID)
		c.Request = c.Request.WithContext(ctx)
		c.Set("tenant_id", tenantID)
		c.Set("functional_role", "gestor")
		c.Next()
	}
}

func TestKeyHandler_CheckOutOverrideGuards(t *testing.T) {
	gin.SetMode(gin.TestMode)
	kRepo := &memoryOpsKeyRepo{items: map[string]*key.Key{
		"k-1": {
			ID: "k-1", TenantID: "t-1", PropertyID: "p-1", Code: "CH-01",
			Location: "Portaria", Status: key.StatusAvailable,
			ContractID: "c-1", GuaranteeStatus: "PENDING_PAYMENT",
		},
	}}
	keySvc := services.NewKeyService(kRepo)

	// Without override permission -> 403
	rDenied := gin.New()
	rDenied.Use(withOpsTenant("t-1", "u-1"))
	rDenied.POST("/keys/:id/checkout", handlers.NewKeyHandler(keySvc).WithPermissionProvider(staticOpsPermProvider{perms: map[string]bool{}}).CheckOut)
	body, _ := json.Marshal(map[string]any{"checked_out_by": "corretor", "override_guarantee_gate": true, "override_reason": "Motivo longo o suficiente"})
	w := httptest.NewRecorder()
	rDenied.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/keys/k-1/checkout", bytes.NewReader(body)))
	require.Equal(t, http.StatusForbidden, w.Code)

	// Approver with short reason -> 400
	rApprove := gin.New()
	rApprove.Use(withOpsTenant("t-1", "u-mgr"))
	rApprove.POST("/keys/:id/checkout", handlers.NewKeyHandler(keySvc).WithPermissionProvider(staticOpsPermProvider{perms: map[string]bool{"deals:approve": true}}).CheckOut)
	shortBody, _ := json.Marshal(map[string]any{"checked_out_by": "corretor", "override_guarantee_gate": true, "override_reason": "curto"})
	w = httptest.NewRecorder()
	rApprove.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/keys/k-1/checkout", bytes.NewReader(shortBody)))
	require.Equal(t, http.StatusBadRequest, w.Code)

	// Approver with valid reason -> 200
	w = httptest.NewRecorder()
	rApprove.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/keys/k-1/checkout", bytes.NewReader(body)))
	require.Equal(t, http.StatusOK, w.Code)
	require.Equal(t, key.StatusCheckedOut, kRepo.items["k-1"].Status)
}

func TestInspectionHandler_UpdateKeysReleasedDTOAndRBAC(t *testing.T) {
	gin.SetMode(gin.TestMode)
	insp := inspection.New("p-1", "c-1", inspection.TypeEntry, "sup-1", "Vistoriador", "t-1", time.Now())
	insp.ID = "insp-1"
	insp.GuaranteeStatus = "PENDING_PAYMENT"
	repo := newTenantScopedInspectionRepo(insp)
	svc := services.NewInspectionService(repo, nil)

	hNoPerm := handlers.NewInspectionHandler(svc).WithPermissionProvider(staticOpsPermProvider{perms: map[string]bool{}})
	rNoPerm := gin.New()
	rNoPerm.Use(withOpsTenant("t-1", "u-1"))
	rNoPerm.PUT("/inspections/:id", hNoPerm.Update)

	// keys_released=true without override while pending -> 422
	bodyBlock, _ := json.Marshal(map[string]any{"keys_released": true})
	w := httptest.NewRecorder()
	rNoPerm.ServeHTTP(w, httptest.NewRequest(http.MethodPut, "/inspections/insp-1", bytes.NewReader(bodyBlock)))
	require.Equal(t, http.StatusUnprocessableEntity, w.Code)

	// Override without permission -> 403
	bodyOverride, _ := json.Marshal(map[string]any{"keys_released": true, "override_guarantee_gate": true, "keys_override_reason": "Autorizado pela diretoria"})
	w = httptest.NewRecorder()
	rNoPerm.ServeHTTP(w, httptest.NewRequest(http.MethodPut, "/inspections/insp-1", bytes.NewReader(bodyOverride)))
	require.Equal(t, http.StatusForbidden, w.Code)

	// Approver with short reason -> 400
	hApprover := handlers.NewInspectionHandler(svc).WithPermissionProvider(staticOpsPermProvider{perms: map[string]bool{"settings:manage_rent_analysis": true}})
	rApprover := gin.New()
	rApprover.Use(withOpsTenant("t-1", "u-mgr"))
	rApprover.PUT("/inspections/:id", hApprover.Update)
	bodyShort, _ := json.Marshal(map[string]any{"keys_released": true, "override_guarantee_gate": true, "keys_override_reason": "ok"})
	w = httptest.NewRecorder()
	rApprover.ServeHTTP(w, httptest.NewRequest(http.MethodPut, "/inspections/insp-1", bytes.NewReader(bodyShort)))
	require.Equal(t, http.StatusBadRequest, w.Code)

	// Approver with valid override -> 200
	w = httptest.NewRecorder()
	rApprover.ServeHTTP(w, httptest.NewRequest(http.MethodPut, "/inspections/insp-1", bytes.NewReader(bodyOverride)))
	require.Equal(t, http.StatusOK, w.Code)
	require.True(t, repo.records["insp-1"].KeysReleased)
}
