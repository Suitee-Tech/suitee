package repositories

// Testes adicionais de construtores, validações de parâmetro e funções puras
// de contract_postgres.go, template_postgres.go e cross_postgres.go.
// Todos os testes rodam sem banco real.

import (
	"context"
	"strings"
	"testing"

	"github.com/oginoino/toca/toca-deal/internal/domain/contract"
	"github.com/oginoino/toca/toca-deal/internal/domain/document"
)

// ─── Construtores — verificação de satisfação de interface ────────────────

// TestNewContractPostgresRepository_ImplementsInterface verifica que o
// construtor devolve um contract.Repository válido.
func TestNewContractPostgresRepository_ImplementsInterface(t *testing.T) {
	var _ contract.Repository = NewContractPostgresRepository(nil)
}

// TestNewTemplatePostgresRepository_ImplementsInterface verifica que o
// construtor devolve um contract.TemplateRepository válido.
func TestNewTemplatePostgresRepository_ImplementsInterface(t *testing.T) {
	var _ contract.TemplateRepository = NewTemplatePostgresRepository(nil)
}

// TestNewDocumentPostgresRepository_ImplementsInterface verifica que o
// construtor devolve um document.RepositoryInterface válido.
func TestNewDocumentPostgresRepository_ImplementsInterface(t *testing.T) {
	var _ document.RepositoryInterface = NewDocumentPostgresRepository(nil)
}

// TestNewLeadPostgresRepository_RetornaNaoNil verifica que o construtor
// devolve um ponteiro não nulo.
func TestNewLeadPostgresRepository_RetornaNaoNil(t *testing.T) {
	repo := NewLeadPostgresRepository(nil)
	if repo == nil {
		t.Fatal("NewLeadPostgresRepository não deveria retornar nil")
	}
}

// TestNewPropertyPostgresRepository_RetornaNaoNil verifica que o construtor
// devolve um ponteiro não nulo.
func TestNewPropertyPostgresRepository_RetornaNaoNil(t *testing.T) {
	repo := NewPropertyPostgresRepository(nil)
	if repo == nil {
		t.Fatal("NewPropertyPostgresRepository não deveria retornar nil")
	}
}

// ─── contractPostgresRepository — validações de parâmetro ─────────────────

// TestContractPostgresRepository_UpdateInTx_TxNilRetornaErro verifica que
// tx=nil é rejeitado explicitamente em UpdateInTx.
func TestContractPostgresRepository_UpdateInTx_TxNilRetornaErro(t *testing.T) {
	repo := &contractPostgresRepository{db: nil}
	c := &contract.Contract{}
	err := repo.UpdateInTx(context.Background(), nil, c)
	if err == nil {
		t.Fatal("esperava erro para tx=nil")
	}
	if !strings.Contains(err.Error(), "nil") {
		t.Errorf("mensagem de erro inesperada: %v", err)
	}
}

// ─── leadPostgresRepository — validações de parâmetro ─────────────────────

// TestLeadPostgresRepository_ClientLeadTenants_AccountIDVazioRetornaSliceVazio
// verifica que accountID vazio devolve slice vazio sem chamar banco.
func TestLeadPostgresRepository_ClientLeadTenants_AccountIDVazioRetornaSliceVazio(t *testing.T) {
	repo := &leadPostgresRepository{db: nil}
	out, err := repo.ClientLeadTenants(context.Background(), "")
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if len(out) != 0 {
		t.Fatalf("esperava slice vazio para accountID vazio, got %d elementos", len(out))
	}
}

// TestLeadPostgresRepository_ClientLeadTenants_SomenteEspacosRetornaVazio
// verifica que accountID com apenas espaços também retorna imediatamente.
func TestLeadPostgresRepository_ClientLeadTenants_SomenteEspacosRetornaVazio(t *testing.T) {
	repo := &leadPostgresRepository{db: nil}
	out, err := repo.ClientLeadTenants(context.Background(), "   ")
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if len(out) != 0 {
		t.Fatalf("esperava slice vazio para accountID com espaços, got %d elementos", len(out))
	}
}

// ─── dealPostgresRepository — FindBySignerIdentity sem identidade ─────────

// TestDealPostgresRepository_FindBySignerIdentity_SemIdentidadeRetornaVazio
// verifica que a busca com documento e email vazios retorna slice vazio
// sem chamar banco (protege contra varredura cross-tenant).
func TestDealPostgresRepository_FindBySignerIdentity_SemIdentidadeRetornaVazio(t *testing.T) {
	repo := &dealPostgresRepository{db: nil}
	out, err := repo.FindBySignerIdentity(context.Background(), "", "")
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if len(out) != 0 {
		t.Fatalf("esperava slice vazio, got %d elementos", len(out))
	}
}

// ─── portalIdentityMatchClauses — cobertura adicional dos branches ─────────

// TestPortalIdentityMatchClauses_SomenteDocumento verifica o branch em que
// apenas o documento está presente (sem email).
func TestPortalIdentityMatchClauses_SomenteDocumento(t *testing.T) {
	clauses, args := portalIdentityMatchClauses("account-99", "")
	if len(clauses) != 2 {
		t.Fatalf("esperava 2 cláusulas (parties e signers), got %d", len(clauses))
	}
	if len(args) != 1 || args[0] != "account-99" {
		t.Fatalf("args inesperados: %#v", args)
	}
	joined := strings.Join(clauses, " ")
	if !strings.Contains(joined, "account_id") {
		t.Fatalf("cláusula não referencia account_id: %s", joined)
	}
	// Sem email, não deve aparecer a comparação de email.
	if strings.Contains(joined, "lower(") {
		t.Fatalf("comparação de email não deveria estar presente: %s", joined)
	}
}

// TestPortalIdentityMatchClauses_SomenteEmail verifica o branch em que
// apenas o email está presente (sem documento/account_id).
func TestPortalIdentityMatchClauses_SomenteEmail(t *testing.T) {
	clauses, args := portalIdentityMatchClauses("", "usuario@example.com")
	if len(clauses) != 2 {
		t.Fatalf("esperava 2 cláusulas (parties e signers), got %d", len(clauses))
	}
	if len(args) != 1 || args[0] != "usuario@example.com" {
		t.Fatalf("args inesperados: %#v", args)
	}
	joined := strings.Join(clauses, " ")
	if !strings.Contains(joined, "lower(") {
		t.Fatalf("comparação de email deve ser case-insensitive: %s", joined)
	}
}

// ─── recommendationPreferences — branches adicionais ──────────────────────

// TestRecommendationPreferences_NilRetornaFalse verifica que interest nil
// não produz preferências.
func TestRecommendationPreferences_NilRetornaFalse(t *testing.T) {
	_, ok := recommendationPreferences(nil)
	if ok {
		t.Fatal("nil não deveria gerar preferências de recomendação")
	}
}

// TestRecommendationPreferences_SliceDeBytes verifica que []byte é aceito
// além de json.RawMessage.
func TestRecommendationPreferences_SliceDeBytes(t *testing.T) {
	payload := []byte(`{"preferred_location":"Moema","price_range":{"max":800000}}`)
	pref, ok := recommendationPreferences(payload)
	if !ok {
		t.Fatal("[]byte válido deveria gerar preferências")
	}
	if pref.PreferredLocation != "Moema" {
		t.Errorf("localização incorreta: %q", pref.PreferredLocation)
	}
}

// TestRecommendationPreferences_TipoArbitrario verifica o branch de
// marshal de tipo arbitrário (interface{} não é RawMessage nem []byte).
func TestRecommendationPreferences_TipoArbitrario(t *testing.T) {
	// Mapa Go será marshaled para JSON internamente.
	interesse := map[string]interface{}{
		"preferred_location": "Ipanema",
		"price_range":        map[string]interface{}{"max": float64(600000)},
	}
	pref, ok := recommendationPreferences(interesse)
	if !ok {
		t.Fatal("mapa Go válido deveria gerar preferências")
	}
	if pref.PreferredLocation != "Ipanema" {
		t.Errorf("localização incorreta: %q", pref.PreferredLocation)
	}
}

// TestRecommendationPreferences_JSONInvalidoRetornaFalse verifica que
// payload inválido não produz preferências.
func TestRecommendationPreferences_JSONInvalidoRetornaFalse(t *testing.T) {
	_, ok := recommendationPreferences([]byte(`{inválido}`))
	if ok {
		t.Fatal("JSON inválido não deveria gerar preferências")
	}
}

// ─── documentPostgresRepository — validação adicional ─────────────────────

// TestDocumentPostgresRepository_GetByID_TenantSomenteEspacosRetornaErro
// verifica que tenant com apenas espaços também é rejeitado (TrimSpace).
func TestDocumentPostgresRepository_GetByID_TenantSomenteEspacosRetornaErro(t *testing.T) {
	repo := &documentPostgresRepository{db: nil}
	_, err := repo.GetByID(context.Background(), "   ", "doc-id")
	if err == nil {
		t.Fatal("tenant com espaços deveria retornar erro")
	}
	if !strings.Contains(err.Error(), "tenant") {
		t.Errorf("mensagem inesperada: %v", err)
	}
}

// ─── CrossPartnership — GrantFrom com grants reais ────────────────────────

// TestCrossPartnership_GrantFrom_ComSharingHabilitada verifica que
// um CrossPartnership com AllowCoBrokering=true não entra em pânico.
func TestCrossPartnership_GrantFrom_ComSharingHabilitada(t *testing.T) {
	p := &CrossPartnership{
		ID:          "agreement-99",
		RequesterID: "req-99",
		TargetID:    "tgt-99",
	}
	// Habilita co-brokering diretamente na estrutura (tipo alias de access.Sharing)
	p.Sharing.AllowCoBrokering = true

	// A função não deve entrar em pânico.
	grant := p.GrantFrom("req-99")
	_ = grant.Allows("any")
}
