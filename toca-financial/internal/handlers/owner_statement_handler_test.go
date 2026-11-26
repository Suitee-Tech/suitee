package handlers

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-financial/internal/domain/managed_bill"
	"github.com/oginoino/toca/toca-financial/internal/domain/transfer"
	repository "github.com/oginoino/toca/toca-financial/internal/repositories"
	service "github.com/oginoino/toca/toca-financial/internal/services"
)

// fakeCrossRepoOwner implementa repository.CrossTenantRepository para os
// testes do OwnerStatementHandler.
type fakeCrossRepoOwner struct {
	leadIDsFunc func(ctx context.Context, tenantID, accountID string) ([]string, error)
}

var _ repository.CrossTenantRepository = (*fakeCrossRepoOwner)(nil)

func (f *fakeCrossRepoOwner) LeadIDsForAccount(ctx context.Context, tenantID, accountID string) ([]string, error) {
	if f.leadIDsFunc != nil {
		return f.leadIDsFunc(ctx, tenantID, accountID)
	}
	return nil, nil
}

func (f *fakeCrossRepoOwner) PropertyOwnerTenant(_ context.Context, _ string) (string, error) {
	return "", nil
}

func (f *fakeCrossRepoOwner) ActivePartnershipBetween(_ context.Context, _, _ string) (*repository.PartnershipFinancials, error) {
	return nil, nil
}

// fakeManagedBillRepoOS implementa managed_bill.Repository (apenas para satisfazer
// a assinatura de NewOwnerStatementService — não é chamado nestes testes).
type fakeManagedBillRepoOS struct{}

var _ managed_bill.Repository = (*fakeManagedBillRepoOS)(nil)

func (f *fakeManagedBillRepoOS) Create(ctx context.Context, bill *managed_bill.ManagedBill) error {
	return nil
}
func (f *fakeManagedBillRepoOS) GetByID(ctx context.Context, tenantID, id string) (*managed_bill.ManagedBill, error) {
	return nil, nil
}
func (f *fakeManagedBillRepoOS) GetBySourceKey(ctx context.Context, tenantID, sourceKey string) (*managed_bill.ManagedBill, error) {
	return nil, nil
}
func (f *fakeManagedBillRepoOS) SumActiveReservedCentsByTransfer(ctx context.Context, tenantID, transferID string) (int64, error) {
	return 0, nil
}
func (f *fakeManagedBillRepoOS) UpdateIfVersion(ctx context.Context, bill *managed_bill.ManagedBill, expectedVersion int64) (bool, error) {
	return false, nil
}
func (f *fakeManagedBillRepoOS) List(ctx context.Context, tenantID string, filter managed_bill.Filter) ([]*managed_bill.ManagedBill, int64, error) {
	return nil, 0, nil
}

// newOwnerStatementRouter cria um roteador Gin de teste para o OwnerStatementHandler.
// withTenant=false omite o tenant do contexto. withAccount=false omite o account.
func newOwnerStatementRouter(
	transferRepo transfer.RepositoryInterface,
	crossRepo repository.CrossTenantRepository,
	withTenant, withAccount bool,
	tenantID, accountID string,
) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := service.NewOwnerStatementService(transferRepo, &fakeManagedBillRepoOS{}, nil)
	h := NewOwnerStatementHandler(svc, crossRepo)
	r := gin.New()
	r.Use(func(c *gin.Context) {
		ctx := c.Request.Context()
		if withTenant {
			ctx = pkgcontext.WithTenantID(ctx, tenantID)
		}
		if withAccount {
			ctx = pkgcontext.WithAccountID(ctx, accountID)
		}
		c.Request = c.Request.WithContext(ctx)
		c.Next()
	})
	r.GET("/owner-statements/:ownerLeadId", h.GetAdmin)
	r.GET("/portal/owner-statements", h.GetMine)
	r.GET("/owner-statements/:ownerLeadId/balance", h.GetBalance)
	return r
}

// TestOwnerStatement_GetAdmin_Success verifica o caminho feliz: tenant + ano/mês válidos.
func TestOwnerStatement_GetAdmin_Success(t *testing.T) {
	// transferRepo sem registros → GenerateMonthly devolve statement vazio mas válido.
	r := newOwnerStatementRouter(
		&fakeTransferRepo{},
		&fakeCrossRepoOwner{},
		true, false, "tenant-os-1", "",
	)
	req := httptest.NewRequest(http.MethodGet, "/owner-statements/lead-abc?year=2024&month=1", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Errorf("esperado 200, got %d — body: %s", w.Code, w.Body)
	}
}

// TestOwnerStatement_GetAdmin_SemTenant verifica que ausência de tenant retorna 403.
func TestOwnerStatement_GetAdmin_SemTenant(t *testing.T) {
	r := newOwnerStatementRouter(
		&fakeTransferRepo{},
		&fakeCrossRepoOwner{},
		false, false, "", "",
	)
	req := httptest.NewRequest(http.MethodGet, "/owner-statements/lead-abc?year=2024&month=1", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Errorf("esperado 403, got %d — body: %s", w.Code, w.Body)
	}
}

// TestOwnerStatement_GetAdmin_AnoInvalido verifica que ano fora do range retorna 422.
func TestOwnerStatement_GetAdmin_AnoInvalido(t *testing.T) {
	r := newOwnerStatementRouter(
		&fakeTransferRepo{},
		&fakeCrossRepoOwner{},
		true, false, "tenant-os-1", "",
	)
	req := httptest.NewRequest(http.MethodGet, "/owner-statements/lead-abc?year=1900&month=1", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusUnprocessableEntity && w.Code != http.StatusBadRequest {
		t.Errorf("esperado 422 ou 400, got %d — body: %s", w.Code, w.Body)
	}
}

// TestOwnerStatement_GetAdmin_MesInvalido verifica que mês fora do range retorna erro.
func TestOwnerStatement_GetAdmin_MesInvalido(t *testing.T) {
	r := newOwnerStatementRouter(
		&fakeTransferRepo{},
		&fakeCrossRepoOwner{},
		true, false, "tenant-os-1", "",
	)
	req := httptest.NewRequest(http.MethodGet, "/owner-statements/lead-abc?year=2024&month=13", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusUnprocessableEntity && w.Code != http.StatusBadRequest {
		t.Errorf("esperado 422 ou 400, got %d — body: %s", w.Code, w.Body)
	}
}

// TestOwnerStatement_GetMine_SemAccount verifica que ausência de account retorna 403.
func TestOwnerStatement_GetMine_SemAccount(t *testing.T) {
	r := newOwnerStatementRouter(
		&fakeTransferRepo{},
		&fakeCrossRepoOwner{},
		true, false, "tenant-os-1", "",
	)
	req := httptest.NewRequest(http.MethodGet, "/portal/owner-statements?year=2024&month=1", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Errorf("esperado 403, got %d — body: %s", w.Code, w.Body)
	}
}

// TestOwnerStatement_GetMine_SemLeads verifica que account sem leads retorna 200 vazio.
func TestOwnerStatement_GetMine_SemLeads(t *testing.T) {
	crossRepo := &fakeCrossRepoOwner{
		leadIDsFunc: func(_ context.Context, _, _ string) ([]string, error) {
			return []string{}, nil
		},
	}
	r := newOwnerStatementRouter(
		&fakeTransferRepo{},
		crossRepo,
		true, true, "tenant-os-1", "account-999",
	)
	req := httptest.NewRequest(http.MethodGet, "/portal/owner-statements?year=2024&month=1", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Errorf("esperado 200, got %d — body: %s", w.Code, w.Body)
	}
}

// TestOwnerStatement_GetMine_ComLead verifica que account com um lead retorna 200.
func TestOwnerStatement_GetMine_ComLead(t *testing.T) {
	crossRepo := &fakeCrossRepoOwner{
		leadIDsFunc: func(_ context.Context, _, _ string) ([]string, error) {
			return []string{"lead-mine-1"}, nil
		},
	}
	r := newOwnerStatementRouter(
		&fakeTransferRepo{},
		crossRepo,
		true, true, "tenant-os-1", "account-me",
	)
	req := httptest.NewRequest(http.MethodGet, "/portal/owner-statements?year=2024&month=1", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Errorf("esperado 200, got %d — body: %s", w.Code, w.Body)
	}
}

// TestOwnerStatement_GetBalance_Success verifica o endpoint de saldo (admin).
func TestOwnerStatement_GetBalance_Success(t *testing.T) {
	r := newOwnerStatementRouter(
		&fakeTransferRepo{},
		&fakeCrossRepoOwner{},
		true, false, "tenant-os-1", "",
	)
	req := httptest.NewRequest(http.MethodGet, "/owner-statements/lead-abc/balance", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Errorf("esperado 200, got %d — body: %s", w.Code, w.Body)
	}
}

// TestOwnerStatement_GetBalance_SemTenant verifica que ausência de tenant retorna 403.
func TestOwnerStatement_GetBalance_SemTenant(t *testing.T) {
	r := newOwnerStatementRouter(
		&fakeTransferRepo{},
		&fakeCrossRepoOwner{},
		false, false, "", "",
	)
	req := httptest.NewRequest(http.MethodGet, "/owner-statements/lead-abc/balance", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Errorf("esperado 403, got %d — body: %s", w.Code, w.Body)
	}
}
