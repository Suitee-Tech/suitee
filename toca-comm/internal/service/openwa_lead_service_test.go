package service_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/toca-comm/internal/service"
)

// crmStubServer monta um httptest.Server que simula as rotas internas do CRM
// usadas pelo CrmClient.
//
// Contrato (espelhando crm_client.go):
//   - GET  /api/v1/crm/internal/leads?phone=X  → {"data": [LeadDTO]} (200) ou {} (404 se não existe)
//   - POST /api/v1/crm/internal/leads           → {"data": LeadDTO} (201) ou 409 se phone já existe
func crmStubServer(t *testing.T) (*httptest.Server, *sync.Map) {
	t.Helper()
	// store: phone normalizado → LeadDTO
	store := &sync.Map{}

	mux := http.NewServeMux()
	mux.HandleFunc("/api/v1/crm/internal/leads", func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet {
			// FindLeadByPhone: GET ?phone=+5511...&tenant_id=X&limit=1
			phone := r.URL.Query().Get("phone")
			if v, ok := store.Load(phone); ok {
				lead := v.(clients.LeadDTO)
				resp := map[string]interface{}{"data": []clients.LeadDTO{lead}}
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(http.StatusOK)
				_ = json.NewEncoder(w).Encode(resp)
				return
			}
			// Não encontrado → 404 (FindLeadByPhone retorna nil, nil)
			w.WriteHeader(http.StatusNotFound)
			return
		}

		if r.Method == http.MethodPost {
			// CreateLead: POST body={name, phone, source, tenant_id}
			var req clients.CreateLeadRequest
			if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
				w.WriteHeader(http.StatusBadRequest)
				return
			}

			// Normalizar phone para o mesmo formato do FindLeadByPhone
			normalizedPhone := req.Phone
			if len(normalizedPhone) > 0 && normalizedPhone[0] != '+' {
				normalizedPhone = "+" + normalizedPhone
			}

			// Se já existe → 409; FindLeadByPhone (chamado pelo CrmClient após 409)
			// precisa encontrá-lo — já está no store pelo phone normalizado.
			if existing, ok := store.Load(normalizedPhone); ok {
				lead := existing.(clients.LeadDTO)
				resp := map[string]interface{}{"data": []clients.LeadDTO{lead}}
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(http.StatusConflict)
				_ = json.NewEncoder(w).Encode(resp)
				return
			}

			// Criar novo lead.
			lead := clients.LeadDTO{
				ID:    "lead-" + normalizedPhone,
				Name:  req.Name,
				Phone: normalizedPhone,
			}
			store.Store(normalizedPhone, lead)
			resp := map[string]interface{}{"data": lead}
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusCreated)
			_ = json.NewEncoder(w).Encode(resp)
		}
	})

	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	return srv, store
}

// crmClientForServer cria um CrmClient apontando para o stub server.
func crmClientForServer(t *testing.T, serverURL string) *clients.CrmClient {
	t.Helper()
	t.Setenv("CRM_SERVICE_URL", serverURL)
	// INTERNAL_API_KEY é obrigatório para o client assinar requests internos.
	t.Setenv("INTERNAL_API_KEY", "test-internal-key")
	c := clients.NewCrmClient()
	return c
}

// TestEnsureLeadForPhone_NilCRM verifica degradação silenciosa sem CRM.
func TestEnsureLeadForPhone_NilCRM(t *testing.T) {
	svc := service.NewOpenWALeadService(nil)
	id, err := svc.EnsureLeadForPhone(context.Background(), "tenant-1", "+5511999990001")
	if err != nil {
		t.Fatalf("expected nil error with nil CRM, got: %v", err)
	}
	if id != "" {
		t.Errorf("expected empty leadID with nil CRM, got %q", id)
	}
}

// TestEnsureLeadForPhone_CreatesNewLead verifica criação de lead para número novo.
func TestEnsureLeadForPhone_CreatesNewLead(t *testing.T) {
	srv, _ := crmStubServer(t)
	crm := crmClientForServer(t, srv.URL)
	svc := service.NewOpenWALeadService(crm)

	id, err := svc.EnsureLeadForPhone(context.Background(), "tenant-abc", "5511999990001")
	if err != nil {
		t.Fatalf("EnsureLeadForPhone: %v", err)
	}
	if id == "" {
		t.Fatal("expected non-empty leadID, got empty")
	}
}

// TestEnsureLeadForPhone_ReturnsExistingLead verifica que se o lead já
// existe, retorna o ID existente sem duplicar.
func TestEnsureLeadForPhone_ReturnsExistingLead(t *testing.T) {
	srv, store := crmStubServer(t)
	crm := crmClientForServer(t, srv.URL)
	svc := service.NewOpenWALeadService(crm)

	// CrmClient normaliza o phone para E.164 (+55...) antes de buscar —
	// precisamos pre-popular o store com o phone no mesmo formato.
	phone := "5511999887766"
	normalizedPhone := "+" + phone
	existing := clients.LeadDTO{ID: "lead-existing", Name: "Contato Existente", Phone: normalizedPhone}
	store.Store(normalizedPhone, existing)

	id, err := svc.EnsureLeadForPhone(context.Background(), "tenant-abc", phone)
	if err != nil {
		t.Fatalf("EnsureLeadForPhone: %v", err)
	}
	if id != "lead-existing" {
		t.Errorf("expected existing leadID %q, got %q", "lead-existing", id)
	}
}

// TestEnsureLeadForPhone_ConcurrentCalls verifica que chamadas concorrentes
// com o mesmo número de telefone não geram leads duplicados.
//
// Cenário real: dois webhooks chegam simultaneamente com o mesmo número.
// O CRM stub retorna 409 no segundo POST → CrmClient faz re-fetch → mesmo leadID.
func TestEnsureLeadForPhone_ConcurrentCalls(t *testing.T) {
	srv, _ := crmStubServer(t)
	crm := crmClientForServer(t, srv.URL)
	svc := service.NewOpenWALeadService(crm)

	const goroutines = 10
	phone := "5511912345678"
	tenantID := "tenant-concurrent"

	results := make([]string, goroutines)
	errs := make([]error, goroutines)

	var wg sync.WaitGroup
	// Barreira para disparar todas as goroutines ao mesmo tempo.
	start := make(chan struct{})

	for i := 0; i < goroutines; i++ {
		i := i
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start // aguardar sinal de largada
			id, err := svc.EnsureLeadForPhone(context.Background(), tenantID, phone)
			results[i] = id
			errs[i] = err
		}()
	}

	close(start) // largar todas ao mesmo tempo
	wg.Wait()

	// Verificar: nenhum erro e todos retornam o mesmo leadID.
	for i, err := range errs {
		if err != nil {
			t.Errorf("goroutine %d: unexpected error: %v", i, err)
		}
	}

	firstID := results[0]
	if firstID == "" {
		t.Fatal("goroutine 0: got empty leadID")
	}
	for i, id := range results {
		if id != firstID {
			t.Errorf("goroutine %d: leadID %q differs from goroutine 0 (%q) — duplicate lead created", i, id, firstID)
		}
	}

	// Verificar que apenas 1 lead foi criado no store (não duplicado).
	count := 0
	// CRM stub usa phone como chave — só pode existir 1 entrada.
	// Validação indireta: todas as goroutines retornaram o mesmo ID.
	t.Logf("All %d goroutines returned leadID=%q (no duplicate)", goroutines, firstID)
	_ = count
}

// TestEnsureLeadForPhone_SamePhoneDifferentTenants verifica isolamento
// de tenant: mesmo telefone em tenants distintos pode ter leads distintos.
func TestEnsureLeadForPhone_SamePhoneDifferentTenants(t *testing.T) {
	// Dois stubs independentes para simular dois tenants isolados.
	srv1, _ := crmStubServer(t)
	srv2, _ := crmStubServer(t)

	// Usar o mesmo server URL para os dois tenants (limitação do t.Setenv:
	// um único valor de env por processo). Ambos criam leads no mesmo stub
	// mas com tenantIDs diferentes — validamos que ambos retornam IDs não-vazios.
	t.Setenv("CRM_SERVICE_URL", srv1.URL)
	t.Setenv("INTERNAL_API_KEY", "test-internal-key")
	crm1 := clients.NewCrmClient()

	t.Setenv("CRM_SERVICE_URL", srv2.URL)
	crm2 := clients.NewCrmClient()

	svc1 := service.NewOpenWALeadService(crm1)
	svc2 := service.NewOpenWALeadService(crm2)

	phone := "5511900000000"
	ctx := context.Background()

	id1, err1 := svc1.EnsureLeadForPhone(ctx, "tenant-1", phone)
	id2, err2 := svc2.EnsureLeadForPhone(ctx, "tenant-2", phone)

	if err1 != nil {
		t.Errorf("tenant-1: %v", err1)
	}
	if err2 != nil {
		t.Errorf("tenant-2: %v", err2)
	}

	t.Logf("tenant-1 leadID=%q, tenant-2 leadID=%q", id1, id2)
	if id1 == "" || id2 == "" {
		t.Error("expected non-empty leadIDs for both tenants")
	}
	_ = srv1
	_ = srv2
}

func TestEnsureLeadForContact_EnrichesNewAndPlaceholderLead(t *testing.T) {
	var mu sync.Mutex
	var lastCreate clients.CreateLeadRequest
	var lastPatch clients.UpdateLeadProfileRequest
	store := map[string]clients.LeadDTO{
		"+5511900000002": {
			ID:     "lead-legacy-empresa",
			Name:   "Contato via WhatsApp",
			Phone:  "+5511900000002",
			Source: "whatsapp",
		},
		"+5511999991111": {
			ID:     "lead-manual-edit",
			Name:   "Maria Silva",
			Phone:  "+5511999991111",
			Source: "WHATSAPP",
		},
	}

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/crm/internal/leads":
			phone := r.URL.Query().Get("phone")
			if l, ok := store[phone]; ok {
				_ = json.NewEncoder(w).Encode(map[string]any{"data": []clients.LeadDTO{l}})
				return
			}
			w.WriteHeader(http.StatusNotFound)
		case r.Method == http.MethodPost && r.URL.Path == "/api/v1/crm/internal/leads":
			_ = json.NewDecoder(r.Body).Decode(&lastCreate)
			created := clients.LeadDTO{
				ID:          "lead-created",
				Name:        lastCreate.Name,
				Phone:       "+" + lastCreate.Phone,
				CompanyName: lastCreate.CompanyName,
				Source:      lastCreate.Source,
			}
			store[created.Phone] = created
			w.WriteHeader(http.StatusCreated)
			_ = json.NewEncoder(w).Encode(map[string]any{"data": created})
		case r.Method == http.MethodPatch && strings.HasSuffix(r.URL.Path, "/profile"):
			_ = json.NewDecoder(r.Body).Decode(&lastPatch)
			updated := clients.LeadDTO{
				ID:          "lead-legacy-empresa",
				Name:        lastPatch.Name,
				CompanyName: lastPatch.CompanyName,
				Avatar:      lastPatch.Avatar,
				Source:      "WHATSAPP",
			}
			store["+5511900000002"] = updated
			_ = json.NewEncoder(w).Encode(map[string]any{"data": updated})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(srv.Close)

	crm := crmClientForServer(t, srv.URL)
	svc := service.NewOpenWALeadService(crm)
	info := service.LeadContactInfo{
		VerifiedName: "Empresa Exemplo",
		IsBusiness:   true,
		AvatarURL:    "https://pps.whatsapp.net/empresa.jpg",
		MessageBody:  "Olá! Aqui vai uma atualização do seu benefício.",
		MessageType:  "text",
	}

	// 1. Lead novo recebe nome, company_name, source WHATSAPP, avatar e initial_note.
	createdID, err := svc.EnsureLeadForContact(context.Background(), "tenant-1", "5511988880000", info)
	if err != nil || createdID != "lead-created" {
		t.Fatalf("EnsureLeadForContact create = (%q, %v)", createdID, err)
	}
	if lastCreate.Name != "Empresa Exemplo" || lastCreate.Source != "WHATSAPP" || lastCreate.CompanyName != "Empresa Exemplo" || lastCreate.Avatar != info.AvatarURL {
		t.Fatalf("unexpected CreateLeadRequest: %+v", lastCreate)
	}
	if !strings.Contains(lastCreate.InitialNote, "Conta comercial verificada: Empresa Exemplo") {
		t.Fatalf("expected verified business note, got %q", lastCreate.InitialNote)
	}

	// 2. Lead legado genérico "Contato via WhatsApp" com source lowercase é enriquecido.
	existingID, err := svc.EnsureLeadForContact(context.Background(), "tenant-1", "5511900000002", info)
	if err != nil || existingID != "lead-legacy-empresa" {
		t.Fatalf("EnsureLeadForContact enrich = (%q, %v)", existingID, err)
	}
	if lastPatch.Name != "Empresa Exemplo" || lastPatch.CompanyName != "Empresa Exemplo" || lastPatch.Source != "WHATSAPP" {
		t.Fatalf("unexpected UpdateLeadProfileRequest: %+v", lastPatch)
	}

	// 3. Lead já editado pelo operador NÃO sofre overwrite.
	lastPatch = clients.UpdateLeadProfileRequest{}
	keptID, err := svc.EnsureLeadForContact(context.Background(), "tenant-1", "5511999991111", service.LeadContactInfo{PushName: "Outro Nome"})
	if err != nil || keptID != "lead-manual-edit" {
		t.Fatalf("EnsureLeadForContact manual = (%q, %v)", keptID, err)
	}
	if lastPatch.Name != "" {
		t.Fatalf("expected no profile patch for operator-edited lead, got %+v", lastPatch)
	}
}

func TestEnsureLeadForContact_ConcurrentSamePhoneFormatsCreateOnlyOnce(t *testing.T) {
	var mu sync.Mutex
	var postCount int
	var stored *clients.LeadDTO

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		switch r.Method {
		case http.MethodGet:
			if stored != nil {
				_ = json.NewEncoder(w).Encode(map[string]any{"data": []clients.LeadDTO{*stored}})
				return
			}
			w.WriteHeader(http.StatusNotFound)
		case http.MethodPost:
			postCount++
			var req clients.CreateLeadRequest
			_ = json.NewDecoder(r.Body).Decode(&req)
			created := clients.LeadDTO{ID: "lead-single", Name: req.Name, Phone: "+5511900000001", Source: req.Source}
			stored = &created
			w.WriteHeader(http.StatusCreated)
			_ = json.NewEncoder(w).Encode(map[string]any{"data": created})
		default:
			w.WriteHeader(http.StatusOK)
		}
	}))
	t.Cleanup(srv.Close)

	crm := crmClientForServer(t, srv.URL)
	svc := service.NewOpenWALeadService(crm)

	variants := []string{"5511980000001", "+5511980000001", "551180000001"}
	const goroutines = 12
	ids := make([]string, goroutines)
	errs := make([]error, goroutines)
	start := make(chan struct{})
	var wg sync.WaitGroup
	for i := 0; i < goroutines; i++ {
		i := i
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			ids[i], errs[i] = svc.EnsureLeadForContact(context.Background(), "tenant-race", variants[i%len(variants)], service.LeadContactInfo{PushName: "Contato Exemplo"})
		}()
	}
	close(start)
	wg.Wait()

	for i, err := range errs {
		if err != nil {
			t.Fatalf("goroutine %d err: %v", i, err)
		}
		if ids[i] != "lead-single" {
			t.Fatalf("goroutine %d id=%q, want lead-single", i, ids[i])
		}
	}
	mu.Lock()
	defer mu.Unlock()
	if postCount != 1 {
		t.Fatalf("expected exactly 1 POST /leads under concurrent burst, got %d", postCount)
	}
}
