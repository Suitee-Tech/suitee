package handlers_test

// handler_coverage_test.go — testes adicionais para aumentar cobertura dos
// handlers de key, ticket e maintenance.
//
// Padrão: fakes via structs implementando as interfaces dos repositórios
// (sem mockgen/gomock). Comentários em pt-BR.

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	appCtx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-ops/internal/handlers"
	"github.com/oginoino/toca/toca-ops/internal/models/key"
	"github.com/oginoino/toca/toca-ops/internal/models/maintenance"
	"github.com/oginoino/toca/toca-ops/internal/models/ticket"
	"github.com/oginoino/toca/toca-ops/internal/services"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// ─── Fake: KeyRepository ──────────────────────────────────────────

type fakeKeyRepo struct {
	keys      map[string]*key.Key
	createErr error
	getErr    error
	updateErr error
	deleteErr error
	listErr   error
}

func newFakeKeyRepo(seed ...*key.Key) *fakeKeyRepo {
	r := &fakeKeyRepo{keys: map[string]*key.Key{}}
	for _, k := range seed {
		r.keys[k.ID] = k
	}
	return r
}

func (r *fakeKeyRepo) Create(_ context.Context, k *key.Key) error {
	if r.createErr != nil {
		return r.createErr
	}
	r.keys[k.ID] = k
	return nil
}

func (r *fakeKeyRepo) GetByID(_ context.Context, tenantID, id string) (*key.Key, error) {
	if r.getErr != nil {
		return nil, r.getErr
	}
	k, ok := r.keys[id]
	if !ok || k.TenantID != tenantID {
		return nil, errors.New("key not found")
	}
	cp := *k
	return &cp, nil
}

func (r *fakeKeyRepo) Update(_ context.Context, k *key.Key) error {
	if r.updateErr != nil {
		return r.updateErr
	}
	r.keys[k.ID] = k
	return nil
}

func (r *fakeKeyRepo) Delete(_ context.Context, tenantID, id string) error {
	if r.deleteErr != nil {
		return r.deleteErr
	}
	delete(r.keys, id)
	return nil
}

func (r *fakeKeyRepo) List(_ context.Context, tenantID, propertyID, status string, limit, offset int64) ([]*key.Key, int64, error) {
	if r.listErr != nil {
		return nil, 0, r.listErr
	}
	out := []*key.Key{}
	for _, k := range r.keys {
		if k.TenantID != tenantID {
			continue
		}
		cp := *k
		out = append(out, &cp)
	}
	return out, int64(len(out)), nil
}

// ─── Fake: TicketRepository ───────────────────────────────────────

type fakeTicketRepo struct {
	tickets   map[string]*ticket.Ticket
	createErr error
	getErr    error
	updateErr error
	listErr   error
}

func newFakeTicketRepo(seed ...*ticket.Ticket) *fakeTicketRepo {
	r := &fakeTicketRepo{tickets: map[string]*ticket.Ticket{}}
	for _, t := range seed {
		r.tickets[t.ID] = t
	}
	return r
}

func (r *fakeTicketRepo) Create(_ context.Context, t *ticket.Ticket) error {
	if r.createErr != nil {
		return r.createErr
	}
	r.tickets[t.ID] = t
	return nil
}

func (r *fakeTicketRepo) GetByID(_ context.Context, tenantID, id string) (*ticket.Ticket, error) {
	if r.getErr != nil {
		return nil, r.getErr
	}
	t, ok := r.tickets[id]
	if !ok || t.TenantID != tenantID {
		return nil, errors.New("ticket not found")
	}
	cp := *t
	return &cp, nil
}

func (r *fakeTicketRepo) Update(_ context.Context, t *ticket.Ticket) error {
	if r.updateErr != nil {
		return r.updateErr
	}
	r.tickets[t.ID] = t
	return nil
}

func (r *fakeTicketRepo) List(_ context.Context, tenantID string, filters ticket.ListFilters) ([]*ticket.Ticket, int64, error) {
	if r.listErr != nil {
		return nil, 0, r.listErr
	}
	var out []*ticket.Ticket
	for _, t := range r.tickets {
		if t.TenantID == tenantID {
			cp := *t
			out = append(out, &cp)
		}
	}
	return out, int64(len(out)), nil
}

func (r *fakeTicketRepo) ListByRequester(_ context.Context, tenantID, accountID string) ([]*ticket.Ticket, error) {
	var out []*ticket.Ticket
	for _, t := range r.tickets {
		if t.TenantID == tenantID && t.RequesterAccountID == accountID {
			cp := *t
			out = append(out, &cp)
		}
	}
	return out, nil
}

// ─── Fake: MaintenanceRepository ─────────────────────────────────

type fakeMaintenanceRepo struct {
	tickets   map[string]*maintenance.MaintenanceTicket
	createErr error
	getErr    error
	updateErr error
	deleteErr error
	listErr   error
}

func newFakeMaintenanceRepo(seed ...*maintenance.MaintenanceTicket) *fakeMaintenanceRepo {
	r := &fakeMaintenanceRepo{tickets: map[string]*maintenance.MaintenanceTicket{}}
	for _, t := range seed {
		r.tickets[t.ID] = t
	}
	return r
}

func (r *fakeMaintenanceRepo) Create(_ context.Context, t *maintenance.MaintenanceTicket) error {
	if r.createErr != nil {
		return r.createErr
	}
	r.tickets[t.ID] = t
	return nil
}

func (r *fakeMaintenanceRepo) GetByID(_ context.Context, tenantID, id string) (*maintenance.MaintenanceTicket, error) {
	if r.getErr != nil {
		return nil, r.getErr
	}
	t, ok := r.tickets[id]
	if !ok || t.TenantID != tenantID {
		return nil, errors.New("maintenance ticket not found")
	}
	cp := *t
	return &cp, nil
}

func (r *fakeMaintenanceRepo) Update(_ context.Context, t *maintenance.MaintenanceTicket) error {
	if r.updateErr != nil {
		return r.updateErr
	}
	r.tickets[t.ID] = t
	return nil
}

func (r *fakeMaintenanceRepo) Delete(_ context.Context, tenantID, id string) error {
	if r.deleteErr != nil {
		return r.deleteErr
	}
	delete(r.tickets, id)
	return nil
}

func (r *fakeMaintenanceRepo) List(_ context.Context, tenantID, status, requesterLeadID, rentalID string, limit, offset int64) ([]*maintenance.MaintenanceTicket, int64, error) {
	if r.listErr != nil {
		return nil, 0, r.listErr
	}
	var out []*maintenance.MaintenanceTicket
	for _, t := range r.tickets {
		if t.TenantID == tenantID {
			cp := *t
			out = append(out, &cp)
		}
	}
	return out, int64(len(out)), nil
}

func (r *fakeMaintenanceRepo) ListByProperty(_ context.Context, tenantID, propertyID string, limit, offset int64) ([]*maintenance.MaintenanceTicket, int64, error) {
	var out []*maintenance.MaintenanceTicket
	for _, t := range r.tickets {
		if t.TenantID == tenantID && t.PropertyID == propertyID {
			cp := *t
			out = append(out, &cp)
		}
	}
	return out, int64(len(out)), nil
}

// ─── Roteadores de teste ──────────────────────────────────────────

// newKeyRouter monta um roteador simples de chaves com o tenant injetado.
func newKeyRouter(repo *fakeKeyRepo, tenantID string) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := services.NewKeyService(repo)
	h := handlers.NewKeyHandler(svc)

	r := gin.New()
	r.Use(func(c *gin.Context) {
		if tenantID != "" {
			c.Request = c.Request.WithContext(appCtx.WithTenantID(c.Request.Context(), tenantID))
		}
		c.Next()
	})
	r.POST("/keys", h.Create)
	r.GET("/keys", h.List)
	r.GET("/keys/:id", h.GetByID)
	r.DELETE("/keys/:id", h.Delete)
	r.POST("/keys/:id/checkout", h.CheckOut)
	r.POST("/keys/:id/checkin", h.CheckIn)
	return r
}

// newTicketRouter monta um roteador simples de tickets com o tenant injetado.
func newTicketRouter(repo *fakeTicketRepo, tenantID string) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := services.NewTicketService(repo, nil)
	h := handlers.NewTicketHandler(svc)

	r := gin.New()
	r.Use(func(c *gin.Context) {
		if tenantID != "" {
			c.Request = c.Request.WithContext(appCtx.WithTenantID(c.Request.Context(), tenantID))
		}
		c.Next()
	})
	r.POST("/tickets", h.Create)
	r.GET("/tickets", h.List)
	r.GET("/tickets/:id", h.GetByID)
	r.PATCH("/tickets/:id/status", h.UpdateStatus)
	r.PATCH("/tickets/:id/assign", h.Assign)
	r.POST("/tickets/:id/comments", h.AddComment)
	return r
}

// newMaintenanceRouter monta um roteador simples de manutenção.
func newMaintenanceRouter(repo *fakeMaintenanceRepo, tenantID string) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := services.NewMaintenanceService(repo, nil)
	h := handlers.NewMaintenanceHandler(svc)

	r := gin.New()
	r.Use(func(c *gin.Context) {
		if tenantID != "" {
			c.Request = c.Request.WithContext(appCtx.WithTenantID(c.Request.Context(), tenantID))
		}
		c.Next()
	})
	r.POST("/maintenance", h.Create)
	r.GET("/maintenance", h.List)
	r.GET("/maintenance/:id", h.GetByID)
	r.PUT("/maintenance/:id", h.Update)
	r.DELETE("/maintenance/:id", h.Delete)
	r.PATCH("/maintenance/:id/status", h.ChangeStatus)
	return r
}

// sampleKey cria uma chave de teste.
func sampleKey(tenantID string) *key.Key {
	k := key.New("prop-1", "K001", "Portaria", "Spare", tenantID)
	return k
}

// sampleTicket cria um ticket de teste.
func sampleTicket(tenantID string) *ticket.Ticket {
	return &ticket.Ticket{
		ID:                 "tkt-" + tenantID,
		TenantID:           tenantID,
		Subject:            "Ar-condicionado quebrado",
		Status:             ticket.TicketStatusOpen,
		RequesterAccountID: "acc-1",
		CreatedAt:          time.Now(),
		UpdatedAt:          time.Now(),
	}
}

// sampleMaintenanceTicket cria um ticket de manutenção.
func sampleMaintenanceTkt(tenantID string) *maintenance.MaintenanceTicket {
	return &maintenance.MaintenanceTicket{
		ID:         "maint-" + tenantID,
		TenantID:   tenantID,
		Type:       "corretiva",
		Category:   "hidraulica",
		PropertyID: "prop-1",
		Requester:  "Maria",
		Profile:    "inquilino",
		Priority:   "alta",
		Status:     maintenance.StatusEmAnalise,
		CreatedAt:  time.Now(),
		UpdatedAt:  time.Now(),
	}
}

// ─── Testes: KeyHandler ───────────────────────────────────────────

func TestKeyHandler_Create_HappyPath(t *testing.T) {
	repo := newFakeKeyRepo()
	r := newKeyRouter(repo, "tenant-k")

	body := `{"property_id":"prop-1","code":"K001","location":"Portaria"}`
	w := doRequest(r, http.MethodPost, "/keys", body)

	assert.Equal(t, http.StatusCreated, w.Code, w.Body.String())
	assert.Contains(t, w.Body.String(), "K001")
}

func TestKeyHandler_Create_MissingTenant_Forbidden(t *testing.T) {
	repo := newFakeKeyRepo()
	r := newKeyRouter(repo, "") // sem tenant

	body := `{"property_id":"prop-1","code":"K001","location":"Portaria"}`
	w := doRequest(r, http.MethodPost, "/keys", body)

	assert.Equal(t, http.StatusForbidden, w.Code)
}

func TestKeyHandler_Create_MissingRequiredFields_BadRequest(t *testing.T) {
	repo := newFakeKeyRepo()
	r := newKeyRouter(repo, "tenant-k")

	// code e location são obrigatórios
	w := doRequest(r, http.MethodPost, "/keys", `{"property_id":"prop-1"}`)
	assert.Equal(t, http.StatusBadRequest, w.Code)
}

func TestKeyHandler_GetByID_HappyPath(t *testing.T) {
	k := sampleKey("tenant-k")
	repo := newFakeKeyRepo(k)
	r := newKeyRouter(repo, "tenant-k")

	w := doRequest(r, http.MethodGet, "/keys/"+k.ID, "")

	assert.Equal(t, http.StatusOK, w.Code)
	assert.Contains(t, w.Body.String(), k.Code)
}

func TestKeyHandler_GetByID_MissingTenant_Forbidden(t *testing.T) {
	k := sampleKey("tenant-k")
	repo := newFakeKeyRepo(k)
	r := newKeyRouter(repo, "")

	w := doRequest(r, http.MethodGet, "/keys/"+k.ID, "")
	assert.Equal(t, http.StatusForbidden, w.Code)
}

func TestKeyHandler_GetByID_NotFound(t *testing.T) {
	repo := newFakeKeyRepo()
	r := newKeyRouter(repo, "tenant-k")

	w := doRequest(r, http.MethodGet, "/keys/nonexistent", "")
	assert.Equal(t, http.StatusNotFound, w.Code)
}

func TestKeyHandler_Delete_HappyPath(t *testing.T) {
	k := sampleKey("tenant-k")
	repo := newFakeKeyRepo(k)
	r := newKeyRouter(repo, "tenant-k")

	w := doRequest(r, http.MethodDelete, "/keys/"+k.ID, "")
	assert.Equal(t, http.StatusOK, w.Code)
	assert.Nil(t, repo.keys[k.ID])
}

func TestKeyHandler_Delete_MissingTenant_Forbidden(t *testing.T) {
	k := sampleKey("tenant-k")
	repo := newFakeKeyRepo(k)
	r := newKeyRouter(repo, "")

	w := doRequest(r, http.MethodDelete, "/keys/"+k.ID, "")
	assert.Equal(t, http.StatusForbidden, w.Code)
}

func TestKeyHandler_Delete_NotFound(t *testing.T) {
	repo := newFakeKeyRepo()
	r := newKeyRouter(repo, "tenant-k")

	w := doRequest(r, http.MethodDelete, "/keys/ghost-id", "")
	assert.Equal(t, http.StatusNotFound, w.Code)
}

func TestKeyHandler_List_HappyPath(t *testing.T) {
	k1 := sampleKey("tenant-k")
	k2 := sampleKey("tenant-k")
	k2.ID = "key-2"
	repo := newFakeKeyRepo(k1, k2)
	r := newKeyRouter(repo, "tenant-k")

	w := doRequest(r, http.MethodGet, "/keys", "")
	assert.Equal(t, http.StatusOK, w.Code)
}

func TestKeyHandler_List_MissingTenant_Forbidden(t *testing.T) {
	repo := newFakeKeyRepo()
	r := newKeyRouter(repo, "")

	w := doRequest(r, http.MethodGet, "/keys", "")
	assert.Equal(t, http.StatusForbidden, w.Code)
}

func TestKeyHandler_CheckOut_HappyPath(t *testing.T) {
	k := sampleKey("tenant-k")
	repo := newFakeKeyRepo(k)
	r := newKeyRouter(repo, "tenant-k")

	w := doRequest(r, http.MethodPost, "/keys/"+k.ID+"/checkout", `{"checked_out_by":"João"}`)
	assert.Equal(t, http.StatusOK, w.Code, w.Body.String())
}

func TestKeyHandler_CheckOut_AlreadyCheckedOut_ValidationError(t *testing.T) {
	k := sampleKey("tenant-k")
	k.Status = key.StatusCheckedOut
	k.CheckedOutBy = "Ana"
	repo := newFakeKeyRepo(k)
	r := newKeyRouter(repo, "tenant-k")

	w := doRequest(r, http.MethodPost, "/keys/"+k.ID+"/checkout", `{"checked_out_by":"João"}`)
	// Chave já retirada: ValidationError
	assert.Equal(t, http.StatusBadRequest, w.Code, w.Body.String())
}

func TestKeyHandler_CheckOut_MissingTenant_Forbidden(t *testing.T) {
	k := sampleKey("tenant-k")
	repo := newFakeKeyRepo(k)
	r := newKeyRouter(repo, "")

	w := doRequest(r, http.MethodPost, "/keys/"+k.ID+"/checkout", `{"checked_out_by":"João"}`)
	assert.Equal(t, http.StatusForbidden, w.Code)
}

func TestKeyHandler_CheckOut_NotFound(t *testing.T) {
	repo := newFakeKeyRepo()
	r := newKeyRouter(repo, "tenant-k")

	w := doRequest(r, http.MethodPost, "/keys/ghost/checkout", `{"checked_out_by":"João"}`)
	assert.Equal(t, http.StatusNotFound, w.Code)
}

func TestKeyHandler_CheckIn_HappyPath(t *testing.T) {
	k := sampleKey("tenant-k")
	k.Status = key.StatusCheckedOut
	k.CheckedOutBy = "João"
	repo := newFakeKeyRepo(k)
	r := newKeyRouter(repo, "tenant-k")

	w := doRequest(r, http.MethodPost, "/keys/"+k.ID+"/checkin", "")
	assert.Equal(t, http.StatusOK, w.Code, w.Body.String())
}

func TestKeyHandler_CheckIn_MissingTenant_Forbidden(t *testing.T) {
	k := sampleKey("tenant-k")
	repo := newFakeKeyRepo(k)
	r := newKeyRouter(repo, "")

	w := doRequest(r, http.MethodPost, "/keys/"+k.ID+"/checkin", "")
	assert.Equal(t, http.StatusForbidden, w.Code)
}

func TestKeyHandler_CheckIn_NotFound(t *testing.T) {
	repo := newFakeKeyRepo()
	r := newKeyRouter(repo, "tenant-k")

	w := doRequest(r, http.MethodPost, "/keys/ghost/checkin", "")
	assert.Equal(t, http.StatusNotFound, w.Code)
}

func TestKeyHandler_CheckIn_AlreadyAvailable_ValidationError(t *testing.T) {
	// Chave disponível (não retirada): devolver não faz sentido
	k := sampleKey("tenant-k")
	k.Status = key.StatusAvailable
	repo := newFakeKeyRepo(k)
	r := newKeyRouter(repo, "tenant-k")

	w := doRequest(r, http.MethodPost, "/keys/"+k.ID+"/checkin", "")
	assert.Equal(t, http.StatusBadRequest, w.Code, w.Body.String())
}

// ─── Testes: TicketHandler ────────────────────────────────────────

func TestTicketHandler_Create_HappyPath(t *testing.T) {
	repo := newFakeTicketRepo()
	r := newTicketRouter(repo, "tenant-t")

	body := `{"subject":"Ar-condicionado","requester_account_id":"acc-1"}`
	w := doRequest(r, http.MethodPost, "/tickets", body)

	assert.Equal(t, http.StatusCreated, w.Code, w.Body.String())
	require.Equal(t, 1, len(repo.tickets))
}

func TestTicketHandler_Create_MissingRequired_BadRequest(t *testing.T) {
	repo := newFakeTicketRepo()
	r := newTicketRouter(repo, "tenant-t")

	// subject é obrigatório
	w := doRequest(r, http.MethodPost, "/tickets", `{"requester_account_id":"acc-1"}`)
	assert.Equal(t, http.StatusBadRequest, w.Code)
}

func TestTicketHandler_Create_MissingTenant_Forbidden(t *testing.T) {
	repo := newFakeTicketRepo()
	r := newTicketRouter(repo, "")

	body := `{"subject":"Ar-condicionado","requester_account_id":"acc-1"}`
	w := doRequest(r, http.MethodPost, "/tickets", body)
	assert.Equal(t, http.StatusForbidden, w.Code)
}

func TestTicketHandler_GetByID_HappyPath(t *testing.T) {
	tkt := sampleTicket("tenant-t")
	repo := newFakeTicketRepo(tkt)
	r := newTicketRouter(repo, "tenant-t")

	w := doRequest(r, http.MethodGet, "/tickets/"+tkt.ID, "")
	assert.Equal(t, http.StatusOK, w.Code)
	assert.Contains(t, w.Body.String(), tkt.Subject)
}

func TestTicketHandler_GetByID_MissingTenant_Forbidden(t *testing.T) {
	tkt := sampleTicket("tenant-t")
	repo := newFakeTicketRepo(tkt)
	r := newTicketRouter(repo, "")

	w := doRequest(r, http.MethodGet, "/tickets/"+tkt.ID, "")
	assert.Equal(t, http.StatusForbidden, w.Code)
}

func TestTicketHandler_GetByID_NotFound(t *testing.T) {
	repo := newFakeTicketRepo()
	r := newTicketRouter(repo, "tenant-t")

	w := doRequest(r, http.MethodGet, "/tickets/ghost", "")
	assert.Equal(t, http.StatusNotFound, w.Code)
}

func TestTicketHandler_List_HappyPath(t *testing.T) {
	t1 := sampleTicket("tenant-t")
	t2 := sampleTicket("tenant-t")
	t2.ID = "tkt-2"
	repo := newFakeTicketRepo(t1, t2)
	r := newTicketRouter(repo, "tenant-t")

	w := doRequest(r, http.MethodGet, "/tickets", "")
	assert.Equal(t, http.StatusOK, w.Code)
}

func TestTicketHandler_List_MissingTenant_Forbidden(t *testing.T) {
	repo := newFakeTicketRepo()
	r := newTicketRouter(repo, "")

	w := doRequest(r, http.MethodGet, "/tickets", "")
	assert.Equal(t, http.StatusForbidden, w.Code)
}

func TestTicketHandler_UpdateStatus_HappyPath(t *testing.T) {
	tkt := sampleTicket("tenant-t")
	repo := newFakeTicketRepo(tkt)
	r := newTicketRouter(repo, "tenant-t")

	w := doRequest(r, http.MethodPatch, "/tickets/"+tkt.ID+"/status",
		`{"status":"in_progress"}`)
	assert.Equal(t, http.StatusOK, w.Code, w.Body.String())
}

func TestTicketHandler_UpdateStatus_MissingRequired_BadRequest(t *testing.T) {
	tkt := sampleTicket("tenant-t")
	repo := newFakeTicketRepo(tkt)
	r := newTicketRouter(repo, "tenant-t")

	w := doRequest(r, http.MethodPatch, "/tickets/"+tkt.ID+"/status", `{}`)
	assert.Equal(t, http.StatusBadRequest, w.Code)
}

func TestTicketHandler_UpdateStatus_MissingTenant_Forbidden(t *testing.T) {
	tkt := sampleTicket("tenant-t")
	repo := newFakeTicketRepo(tkt)
	r := newTicketRouter(repo, "")

	w := doRequest(r, http.MethodPatch, "/tickets/"+tkt.ID+"/status", `{"status":"closed"}`)
	assert.Equal(t, http.StatusForbidden, w.Code)
}

func TestTicketHandler_Assign_HappyPath(t *testing.T) {
	tkt := sampleTicket("tenant-t")
	repo := newFakeTicketRepo(tkt)
	r := newTicketRouter(repo, "tenant-t")

	w := doRequest(r, http.MethodPatch, "/tickets/"+tkt.ID+"/assign",
		`{"assignee_id":"agent-1","assignee_name":"Carlos"}`)
	assert.Equal(t, http.StatusOK, w.Code, w.Body.String())
}

func TestTicketHandler_Assign_MissingRequired_BadRequest(t *testing.T) {
	tkt := sampleTicket("tenant-t")
	repo := newFakeTicketRepo(tkt)
	r := newTicketRouter(repo, "tenant-t")

	w := doRequest(r, http.MethodPatch, "/tickets/"+tkt.ID+"/assign", `{}`)
	assert.Equal(t, http.StatusBadRequest, w.Code)
}

func TestTicketHandler_Assign_MissingTenant_Forbidden(t *testing.T) {
	tkt := sampleTicket("tenant-t")
	repo := newFakeTicketRepo(tkt)
	r := newTicketRouter(repo, "")

	w := doRequest(r, http.MethodPatch, "/tickets/"+tkt.ID+"/assign", `{"assignee_id":"agent-1"}`)
	assert.Equal(t, http.StatusForbidden, w.Code)
}

func TestTicketHandler_AddComment_HappyPath(t *testing.T) {
	tkt := sampleTicket("tenant-t")
	repo := newFakeTicketRepo(tkt)
	r := newTicketRouter(repo, "tenant-t")

	body := `{"author_id":"acc-1","author_type":"operator","content":"Verificando o problema."}`
	w := doRequest(r, http.MethodPost, "/tickets/"+tkt.ID+"/comments", body)
	assert.Equal(t, http.StatusCreated, w.Code, w.Body.String())
}

func TestTicketHandler_AddComment_MissingRequired_BadRequest(t *testing.T) {
	tkt := sampleTicket("tenant-t")
	repo := newFakeTicketRepo(tkt)
	r := newTicketRouter(repo, "tenant-t")

	// content é obrigatório
	w := doRequest(r, http.MethodPost, "/tickets/"+tkt.ID+"/comments",
		`{"author_id":"acc-1","author_type":"operator"}`)
	assert.Equal(t, http.StatusBadRequest, w.Code)
}

func TestTicketHandler_AddComment_MissingTenant_Forbidden(t *testing.T) {
	tkt := sampleTicket("tenant-t")
	repo := newFakeTicketRepo(tkt)
	r := newTicketRouter(repo, "")

	body := `{"author_id":"acc-1","author_type":"operator","content":"oi"}`
	w := doRequest(r, http.MethodPost, "/tickets/"+tkt.ID+"/comments", body)
	assert.Equal(t, http.StatusForbidden, w.Code)
}

// ─── Testes: MaintenanceHandler ───────────────────────────────────

func TestMaintenanceHandler_Create_HappyPath(t *testing.T) {
	repo := newFakeMaintenanceRepo()
	r := newMaintenanceRouter(repo, "tenant-m")

	body := `{"type":"corretiva","category":"hidraulica","property_id":"prop-1","requester":"Maria","profile":"inquilino","priority":"alta"}`
	w := doRequest(r, http.MethodPost, "/maintenance", body)

	assert.Equal(t, http.StatusCreated, w.Code, w.Body.String())
}

func TestMaintenanceHandler_Create_MissingRequired_BadRequest(t *testing.T) {
	repo := newFakeMaintenanceRepo()
	r := newMaintenanceRouter(repo, "tenant-m")

	// requester e profile são obrigatórios
	w := doRequest(r, http.MethodPost, "/maintenance",
		`{"type":"corretiva","category":"hidraulica","property_id":"prop-1","priority":"alta"}`)
	assert.Equal(t, http.StatusBadRequest, w.Code)
}

func TestMaintenanceHandler_Create_MissingTenant_Forbidden(t *testing.T) {
	repo := newFakeMaintenanceRepo()
	r := newMaintenanceRouter(repo, "")

	body := `{"type":"corretiva","category":"hidraulica","property_id":"prop-1","requester":"Maria","profile":"inquilino","priority":"alta"}`
	w := doRequest(r, http.MethodPost, "/maintenance", body)
	assert.Equal(t, http.StatusForbidden, w.Code)
}

func TestMaintenanceHandler_Create_InvalidPayerRole_BadRequest(t *testing.T) {
	repo := newFakeMaintenanceRepo()
	r := newMaintenanceRouter(repo, "tenant-m")

	body := `{"type":"corretiva","category":"hidraulica","property_id":"prop-1","requester":"Maria","profile":"inquilino","priority":"alta","payer_role":"invalid"}`
	w := doRequest(r, http.MethodPost, "/maintenance", body)
	assert.Equal(t, http.StatusBadRequest, w.Code)
}

func TestMaintenanceHandler_Create_InvalidBillingTarget_BadRequest(t *testing.T) {
	repo := newFakeMaintenanceRepo()
	r := newMaintenanceRouter(repo, "tenant-m")

	body := `{"type":"corretiva","category":"hidraulica","property_id":"prop-1","requester":"Maria","profile":"inquilino","priority":"alta","billing_target":"invalid"}`
	w := doRequest(r, http.MethodPost, "/maintenance", body)
	assert.Equal(t, http.StatusBadRequest, w.Code)
}

func TestMaintenanceHandler_Create_InvalidAdvancedBy_BadRequest(t *testing.T) {
	repo := newFakeMaintenanceRepo()
	r := newMaintenanceRouter(repo, "tenant-m")

	body := `{"type":"corretiva","category":"hidraulica","property_id":"prop-1","requester":"Maria","profile":"inquilino","priority":"alta","advanced_by":"invalid"}`
	w := doRequest(r, http.MethodPost, "/maintenance", body)
	assert.Equal(t, http.StatusBadRequest, w.Code)
}

func TestMaintenanceHandler_Create_InvalidScheduledAt_BadRequest(t *testing.T) {
	repo := newFakeMaintenanceRepo()
	r := newMaintenanceRouter(repo, "tenant-m")

	body := `{"type":"corretiva","category":"hidraulica","property_id":"prop-1","requester":"Maria","profile":"inquilino","priority":"alta","scheduled_at":"nao-e-rfc3339"}`
	w := doRequest(r, http.MethodPost, "/maintenance", body)
	assert.Equal(t, http.StatusBadRequest, w.Code)
}

func TestMaintenanceHandler_GetByID_HappyPath(t *testing.T) {
	maint := sampleMaintenanceTkt("tenant-m")
	repo := newFakeMaintenanceRepo(maint)
	r := newMaintenanceRouter(repo, "tenant-m")

	w := doRequest(r, http.MethodGet, "/maintenance/"+maint.ID, "")
	assert.Equal(t, http.StatusOK, w.Code)
}

func TestMaintenanceHandler_GetByID_MissingTenant_Forbidden(t *testing.T) {
	maint := sampleMaintenanceTkt("tenant-m")
	repo := newFakeMaintenanceRepo(maint)
	r := newMaintenanceRouter(repo, "")

	w := doRequest(r, http.MethodGet, "/maintenance/"+maint.ID, "")
	assert.Equal(t, http.StatusForbidden, w.Code)
}

func TestMaintenanceHandler_GetByID_NotFound(t *testing.T) {
	repo := newFakeMaintenanceRepo()
	r := newMaintenanceRouter(repo, "tenant-m")

	w := doRequest(r, http.MethodGet, "/maintenance/ghost-id", "")
	assert.Equal(t, http.StatusNotFound, w.Code)
}

func TestMaintenanceHandler_Update_HappyPath(t *testing.T) {
	maint := sampleMaintenanceTkt("tenant-m")
	repo := newFakeMaintenanceRepo(maint)
	r := newMaintenanceRouter(repo, "tenant-m")

	w := doRequest(r, http.MethodPut, "/maintenance/"+maint.ID, `{"description":"Vazamento na pia"}`)
	assert.Equal(t, http.StatusOK, w.Code, w.Body.String())
}

func TestMaintenanceHandler_Update_MissingTenant_Forbidden(t *testing.T) {
	maint := sampleMaintenanceTkt("tenant-m")
	repo := newFakeMaintenanceRepo(maint)
	r := newMaintenanceRouter(repo, "")

	w := doRequest(r, http.MethodPut, "/maintenance/"+maint.ID, `{"description":"x"}`)
	assert.Equal(t, http.StatusForbidden, w.Code)
}

func TestMaintenanceHandler_Update_NotFound(t *testing.T) {
	repo := newFakeMaintenanceRepo()
	r := newMaintenanceRouter(repo, "tenant-m")

	w := doRequest(r, http.MethodPut, "/maintenance/ghost-id", `{"description":"x"}`)
	assert.Equal(t, http.StatusNotFound, w.Code)
}

// Atualizar manutenção com payer_role inválido retorna 403 porque a verificação
// de autoridade financeira (requireBillingAuthority) ocorre antes da validação
// do campo — sem provider configurado, qualquer efeito financeiro é negado.
func TestMaintenanceHandler_Update_InvalidPayerRole_ForbiddenBeforeValidation(t *testing.T) {
	maint := sampleMaintenanceTkt("tenant-m")
	repo := newFakeMaintenanceRepo(maint)
	r := newMaintenanceRouter(repo, "tenant-m")

	// payer_role não-vazio dispara updateHasBillingEffect → requireBillingAuthority → 403
	w := doRequest(r, http.MethodPut, "/maintenance/"+maint.ID, `{"payer_role":"batman"}`)
	assert.Equal(t, http.StatusForbidden, w.Code)
}

func TestMaintenanceHandler_Update_InvalidScheduledAt_BadRequest(t *testing.T) {
	maint := sampleMaintenanceTkt("tenant-m")
	repo := newFakeMaintenanceRepo(maint)
	r := newMaintenanceRouter(repo, "tenant-m")

	w := doRequest(r, http.MethodPut, "/maintenance/"+maint.ID, `{"scheduled_at":"nao-e-rfc3339"}`)
	assert.Equal(t, http.StatusBadRequest, w.Code)
}

func TestMaintenanceHandler_Delete_HappyPath(t *testing.T) {
	maint := sampleMaintenanceTkt("tenant-m")
	repo := newFakeMaintenanceRepo(maint)
	r := newMaintenanceRouter(repo, "tenant-m")

	w := doRequest(r, http.MethodDelete, "/maintenance/"+maint.ID, "")
	assert.Equal(t, http.StatusOK, w.Code)
}

func TestMaintenanceHandler_Delete_MissingTenant_Forbidden(t *testing.T) {
	maint := sampleMaintenanceTkt("tenant-m")
	repo := newFakeMaintenanceRepo(maint)
	r := newMaintenanceRouter(repo, "")

	w := doRequest(r, http.MethodDelete, "/maintenance/"+maint.ID, "")
	assert.Equal(t, http.StatusForbidden, w.Code)
}

func TestMaintenanceHandler_Delete_NotFound(t *testing.T) {
	repo := newFakeMaintenanceRepo()
	r := newMaintenanceRouter(repo, "tenant-m")

	w := doRequest(r, http.MethodDelete, "/maintenance/ghost-id", "")
	assert.Equal(t, http.StatusNotFound, w.Code)
}

func TestMaintenanceHandler_List_HappyPath(t *testing.T) {
	m1 := sampleMaintenanceTkt("tenant-m")
	m2 := sampleMaintenanceTkt("tenant-m")
	m2.ID = "maint-2"
	repo := newFakeMaintenanceRepo(m1, m2)
	r := newMaintenanceRouter(repo, "tenant-m")

	w := doRequest(r, http.MethodGet, "/maintenance", "")
	assert.Equal(t, http.StatusOK, w.Code)
}

func TestMaintenanceHandler_List_ByPropertyID(t *testing.T) {
	m1 := sampleMaintenanceTkt("tenant-m")
	m1.ID = "maint-p1-open"
	m1.PropertyID = "prop-1"
	m1.Status = maintenance.StatusEmAnalise

	m2 := sampleMaintenanceTkt("tenant-m")
	m2.ID = "maint-p1-done"
	m2.PropertyID = "prop-1"
	m2.Status = maintenance.StatusConcluido

	m3 := sampleMaintenanceTkt("tenant-m")
	m3.ID = "maint-p2"
	m3.PropertyID = "prop-2"

	repo := newFakeMaintenanceRepo(m1, m2, m3)
	r := newMaintenanceRouter(repo, "tenant-m")

	w := doRequest(r, http.MethodGet, "/maintenance?property_id=prop-1", "")
	assert.Equal(t, http.StatusOK, w.Code)
	assert.Contains(t, w.Body.String(), "maint-p1-open")
	assert.Contains(t, w.Body.String(), "maint-p1-done")
	assert.NotContains(t, w.Body.String(), "maint-p2")

	wStatus := doRequest(r, http.MethodGet, "/maintenance?property_id=prop-1&status=Em%20An%C3%A1lise", "")
	assert.Equal(t, http.StatusOK, wStatus.Code)
	assert.Contains(t, wStatus.Body.String(), "maint-p1-open")
	assert.NotContains(t, wStatus.Body.String(), "maint-p1-done")

	// limit=0 and negative offset must clamp cleanly instead of panicking on offset/limit
	wClamp := doRequest(r, http.MethodGet, "/maintenance?property_id=prop-1&limit=0&offset=-5", "")
	assert.Equal(t, http.StatusOK, wClamp.Code)
}

func TestMaintenanceHandler_ChangeStatus_HappyPath(t *testing.T) {
	maint := sampleMaintenanceTkt("tenant-m")
	repo := newFakeMaintenanceRepo(maint)
	r := newMaintenanceRouter(repo, "tenant-m")

	w := doRequest(r, http.MethodPatch, "/maintenance/"+maint.ID+"/status",
		`{"status":"Em Andamento"}`)
	assert.Equal(t, http.StatusOK, w.Code, w.Body.String())
}

func TestMaintenanceHandler_ChangeStatus_MissingRequired_BadRequest(t *testing.T) {
	maint := sampleMaintenanceTkt("tenant-m")
	repo := newFakeMaintenanceRepo(maint)
	r := newMaintenanceRouter(repo, "tenant-m")

	w := doRequest(r, http.MethodPatch, "/maintenance/"+maint.ID+"/status", `{}`)
	assert.Equal(t, http.StatusBadRequest, w.Code)
}

func TestMaintenanceHandler_ChangeStatus_MissingTenant_Forbidden(t *testing.T) {
	maint := sampleMaintenanceTkt("tenant-m")
	repo := newFakeMaintenanceRepo(maint)
	r := newMaintenanceRouter(repo, "")

	w := doRequest(r, http.MethodPatch, "/maintenance/"+maint.ID+"/status", `{"status":"Concluído"}`)
	assert.Equal(t, http.StatusForbidden, w.Code)
}

func TestMaintenanceHandler_ChangeStatus_NotFound(t *testing.T) {
	repo := newFakeMaintenanceRepo()
	r := newMaintenanceRouter(repo, "tenant-m")

	w := doRequest(r, http.MethodPatch, "/maintenance/ghost-id/status", `{"status":"Em Andamento"}`)
	assert.Equal(t, http.StatusNotFound, w.Code)
}

// ─── Testes: InspectionHandler — casos adicionais ─────────────────

// newInspectionListRouter monta roteador com a rota List (não disponível em newInspectionRouter).
func newInspectionListRouter(repo *tenantScopedInspectionRepo, tenantID string) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := services.NewInspectionService(repo, nil)
	h := handlers.NewInspectionHandler(svc)

	r := gin.New()
	r.Use(func(c *gin.Context) {
		if tenantID != "" {
			c.Request = c.Request.WithContext(appCtx.WithTenantID(c.Request.Context(), tenantID))
		}
		c.Next()
	})
	r.GET("/api/v1/inspections", h.List)
	return r
}

func TestInspectionHandler_List_HappyPath(t *testing.T) {
	insp := seedInspection("tenant-A")
	repo := newTenantScopedInspectionRepo(insp)
	r := newInspectionListRouter(repo, "tenant-A")

	w := doRequest(r, http.MethodGet, "/api/v1/inspections", "")
	assert.Equal(t, http.StatusOK, w.Code)
}

func TestInspectionHandler_List_MissingTenant_Forbidden(t *testing.T) {
	repo := newTenantScopedInspectionRepo()
	r := newInspectionListRouter(repo, "")

	w := doRequest(r, http.MethodGet, "/api/v1/inspections", "")
	assert.Equal(t, http.StatusForbidden, w.Code)
}

// Criar inspeção sem tenant → 403.
func TestInspectionHandler_Create_MissingTenant_Forbidden(t *testing.T) {
	gin.SetMode(gin.TestMode)
	repo := newTenantScopedInspectionRepo()
	svc := services.NewInspectionService(repo, nil)
	h := handlers.NewInspectionHandler(svc)

	r := gin.New()
	// Sem injetar tenant no contexto
	r.POST("/api/v1/inspections", h.Create)

	body := strings.NewReader(`{"property_id":"p1","type":"entrada","scheduled_date":"2026-12-01T10:00:00Z","inspector_id":"ins-1","inspector_name":"Maria"}`)
	req := newRequest(http.MethodPost, "/api/v1/inspections", body, "application/json")
	w := doReq(r, req)
	assert.Equal(t, http.StatusForbidden, w.Code)
}

// Update de inspeção com TimeZone inválido → 400.
func TestInspectionHandler_Update_InvalidTimeZone_BadRequest(t *testing.T) {
	insp := seedInspection("tenant-A")
	repo := newTenantScopedInspectionRepo(insp)
	router := newInspectionRouter(repo, "tenant-A")

	w := doRequest(router, http.MethodPut, "/api/v1/inspections/"+insp.ID,
		`{"time_zone":"Mars/Olympus"}`)
	assert.Equal(t, http.StatusBadRequest, w.Code, w.Body.String())
}

// GetTemplate sem tenant → 403.
func TestInspectionHandler_GetTemplate_MissingTenant_Forbidden(t *testing.T) {
	gin.SetMode(gin.TestMode)
	repo := newTenantScopedInspectionRepo()
	svc := services.NewInspectionService(repo, nil)
	h := handlers.NewInspectionHandler(svc)

	r := gin.New()
	r.GET("/api/v1/inspections/template", h.GetTemplate)

	req := newRequest(http.MethodGet, "/api/v1/inspections/template", nil, "")
	w := doReq(r, req)
	assert.Equal(t, http.StatusForbidden, w.Code)
}

// GetTemplate com tenant → 200 e template default.
func TestInspectionHandler_GetTemplate_HappyPath(t *testing.T) {
	repo := newTenantScopedInspectionRepo()
	_ = newInspectionRouter(repo, "tenant-A") // referência para evitar unused

	// Adicionar a rota de template ao roteador de teste
	gin.SetMode(gin.TestMode)
	svc := services.NewInspectionService(repo, nil)
	h := handlers.NewInspectionHandler(svc)
	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Request = c.Request.WithContext(appCtx.WithTenantID(c.Request.Context(), "tenant-A"))
		c.Next()
	})
	r.GET("/api/v1/inspections/template", h.GetTemplate)

	w := doRequest(r, http.MethodGet, "/api/v1/inspections/template", "")
	assert.Equal(t, http.StatusOK, w.Code)
	assert.Contains(t, w.Body.String(), "Sala") // parte do template default
}

// RecordDeductions sem tenant → 403.
func TestInspectionHandler_RecordDeductions_MissingTenant_Forbidden(t *testing.T) {
	gin.SetMode(gin.TestMode)
	repo := newTenantScopedInspectionRepo()
	svc := services.NewInspectionService(repo, nil)
	h := handlers.NewInspectionHandler(svc)

	r := gin.New()
	r.POST("/api/v1/inspections/:id/deductions", h.RecordDeductions)

	w := doRequest(r, http.MethodPost, "/api/v1/inspections/insp-1/deductions",
		`{"deductions":[{"room":"Sala","description":"Pintura","amount":100}]}`)
	assert.Equal(t, http.StatusForbidden, w.Code)
}

// ─── helpers privados de request ──────────────────────────────────

func newRequest(method, path string, body io.Reader, contentType string) *http.Request {
	req := httptest.NewRequest(method, path, body)
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	return req
}

func doReq(r *gin.Engine, req *http.Request) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}
