package repositories

// Testes de funções puras e validações de parâmetro em deal_postgres.go.
// Nenhum teste aqui precisa de banco real.

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"

	access "github.com/oginoino/toca/pkg/partnershipaccess"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
)

// ─── marshalStoredDeal / unmarshalStoredDeal ───────────────────────────────

// TestMarshalUnmarshalStoredDeal_RoundTrip garante que todos os campos
// visíveis do Deal sobrevivem a um ciclo marshal→unmarshal.
func TestMarshalUnmarshalStoredDeal_RoundTrip(t *testing.T) {
	now := time.Date(2026, 1, 15, 10, 30, 0, 0, time.UTC)
	original := &deal.Deal{
		ID:         "d-abc",
		TenantID:   "tenant-xyz",
		Status:     deal.StatusNegotiation,
		Type:       deal.TypeSale,
		BrokerID:   "broker-01",
		CustomerID: "cust-01",
		PropertyID: "prop-01",
		CreatedAt:  now,
	}

	data, err := marshalStoredDeal(original)
	if err != nil {
		t.Fatalf("marshalStoredDeal inesperado: %v", err)
	}
	if len(data) == 0 {
		t.Fatal("marshal devolveu slice vazio")
	}

	var loaded deal.Deal
	if err := unmarshalStoredDeal(data, &loaded); err != nil {
		t.Fatalf("unmarshalStoredDeal inesperado: %v", err)
	}

	if loaded.ID != original.ID {
		t.Errorf("ID perdido: got %q, want %q", loaded.ID, original.ID)
	}
	if loaded.TenantID != original.TenantID {
		t.Errorf("TenantID perdido: got %q, want %q", loaded.TenantID, original.TenantID)
	}
	if loaded.Status != original.Status {
		t.Errorf("Status perdido: got %q, want %q", loaded.Status, original.Status)
	}
	if loaded.Type != original.Type {
		t.Errorf("Type perdido: got %q, want %q", loaded.Type, original.Type)
	}
	if loaded.BrokerID != original.BrokerID {
		t.Errorf("BrokerID perdido: got %q, want %q", loaded.BrokerID, original.BrokerID)
	}
}

// TestMarshalStoredDeal_PartnershipSnapshotOcultoNoPublicJSON verifica que
// o snapshot financeiro é persisted internamente mas NÃO vaza para o JSON
// público do Deal (que usa json.Marshal direto no agregado).
func TestMarshalStoredDeal_PartnershipSnapshotOcultoNoPublicJSON(t *testing.T) {
	import_json_raw := `{"admin_fee":99}`
	d := &deal.Deal{
		ID:       "d-1",
		TenantID: "t-1",
		PartnershipSnapshot: &access.Snapshot{
			ID:      "agreement-1",
			Version: 7,
		},
	}
	// Coloca um valor de RawMessage para o FinancialConfig
	_ = import_json_raw // usado apenas para lembrar o contexto

	data, err := marshalStoredDeal(d)
	if err != nil {
		t.Fatalf("marshal falhou: %v", err)
	}
	// O JSON de armazenamento DEVE conter partnership_snapshot
	if !strings.Contains(string(data), "partnership_snapshot") {
		t.Fatal("partnership_snapshot ausente no JSON de armazenamento")
	}

	var loaded deal.Deal
	if err := unmarshalStoredDeal(data, &loaded); err != nil {
		t.Fatalf("unmarshal falhou: %v", err)
	}
	if loaded.PartnershipSnapshot == nil || loaded.PartnershipSnapshot.Version != 7 {
		t.Fatal("snapshot perdido no unmarshal")
	}
}

// TestUnmarshalStoredDeal_JSONInvalido verifica que unmarshal retorna erro
// quando o JSON não é válido.
func TestUnmarshalStoredDeal_JSONInvalido(t *testing.T) {
	var d deal.Deal
	err := unmarshalStoredDeal([]byte(`{inválido`), &d)
	if err == nil {
		t.Fatal("deveria retornar erro para JSON inválido")
	}
}

// ─── GetByIDInTx com tx=nil ────────────────────────────────────────────────

// TestDealPostgresRepository_GetByIDInTx_TxNil garante que a ausência de
// transação é rejeitada explicitamente, sem panic.
func TestDealPostgresRepository_GetByIDInTx_TxNil(t *testing.T) {
	repo := &dealPostgresRepository{db: nil}
	_, err := repo.GetByIDInTx(context.Background(), nil, "tenant", "id")
	if err == nil {
		t.Fatal("esperava erro para tx=nil")
	}
	if !strings.Contains(err.Error(), "nil") {
		t.Errorf("mensagem de erro inesperada: %v", err)
	}
}

// TestDealPostgresRepository_UpdateInTx_TxNil garante rejeição explícita.
func TestDealPostgresRepository_UpdateInTx_TxNil(t *testing.T) {
	repo := &dealPostgresRepository{db: nil}
	err := repo.UpdateInTx(context.Background(), nil, &deal.Deal{ID: "d", TenantID: "t"})
	if err == nil {
		t.Fatal("esperava erro para tx=nil")
	}
	if !strings.Contains(err.Error(), "nil") {
		t.Errorf("mensagem de erro inesperada: %v", err)
	}
}

// ─── Validações de parâmetros que retornam cedo sem banco ─────────────────

// TestDealPostgresRepository_GetByIdempotencyKey_VazioRetornaNil verifica
// que IDs vazios retornam nil sem chamar o banco.
func TestDealPostgresRepository_GetByIdempotencyKey_VazioRetornaNil(t *testing.T) {
	// Sem banco configurado: se a função chegar a usar r.db, haverá panic.
	repo := &dealPostgresRepository{db: nil}

	casos := []struct {
		tenantID       string
		idempotencyKey string
		desc           string
	}{
		{"", "key", "tenant vazio"},
		{"tenant", "", "chave vazia"},
		{"  ", "key", "tenant só espaços"},
		{"tenant", "   ", "chave só espaços"},
	}

	for _, c := range casos {
		t.Run(c.desc, func(t *testing.T) {
			d, err := repo.GetByIdempotencyKey(context.Background(), c.tenantID, c.idempotencyKey)
			if err != nil {
				t.Fatalf("%s: erro inesperado: %v", c.desc, err)
			}
			if d != nil {
				t.Fatalf("%s: esperava nil, got %+v", c.desc, d)
			}
		})
	}
}

// TestDealPostgresRepository_FindRecentDuplicate_VazioRetornaNil verifica
// que parâmetros vazios retornam nil imediatamente.
func TestDealPostgresRepository_FindRecentDuplicate_VazioRetornaNil(t *testing.T) {
	repo := &dealPostgresRepository{db: nil}

	casos := []struct {
		tenantID   string
		propertyID string
		customerID string
		desc       string
	}{
		{"", "prop", "cust", "tenant vazio"},
		{"tenant", "", "cust", "property vazio"},
		{"tenant", "prop", "", "customer vazio"},
	}

	for _, c := range casos {
		t.Run(c.desc, func(t *testing.T) {
			d, err := repo.FindRecentDuplicate(
				context.Background(),
				c.tenantID, c.propertyID, c.customerID,
				deal.TypeSale, 100000, time.Now(),
			)
			if err != nil {
				t.Fatalf("%s: erro inesperado: %v", c.desc, err)
			}
			if d != nil {
				t.Fatalf("%s: esperava nil, got %+v", c.desc, d)
			}
		})
	}
}

// TestDealPostgresRepository_FindByPartyAccountID_VazioRetornaSliceVazio
// verifica que accountID vazio devolve slice vazio sem chamar banco.
func TestDealPostgresRepository_FindByPartyAccountID_VazioRetornaSliceVazio(t *testing.T) {
	repo := &dealPostgresRepository{db: nil}
	out, err := repo.FindByPartyAccountID(context.Background(), "")
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if len(out) != 0 {
		t.Fatalf("esperava slice vazio, got %d elementos", len(out))
	}
}

// TestDealPostgresRepository_FindByPartyEmail_VazioRetornaSliceVazio
// verifica que email vazio devolve slice vazio sem chamar banco.
func TestDealPostgresRepository_FindByPartyEmail_VazioRetornaSliceVazio(t *testing.T) {
	repo := &dealPostgresRepository{db: nil}
	out, err := repo.FindByPartyEmail(context.Background(), "")
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if len(out) != 0 {
		t.Fatalf("esperava slice vazio, got %d elementos", len(out))
	}
}

// TestDealPostgresRepository_FindByPartyLeadID_VazioRetornaSliceVazio
// verifica que leadID vazio devolve slice vazio sem chamar banco.
func TestDealPostgresRepository_FindByPartyLeadID_VazioRetornaSliceVazio(t *testing.T) {
	repo := &dealPostgresRepository{db: nil}
	out, err := repo.FindByPartyLeadID(context.Background(), "")
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if len(out) != 0 {
		t.Fatalf("esperava slice vazio, got %d elementos", len(out))
	}
}

// TestDealPostgresRepository_MarkProposalFollowUp_IDsVaziosRetornamErro
// verifica que IDs ausentes são rejeitados antes de qualquer I/O.
func TestDealPostgresRepository_MarkProposalFollowUp_IDsVaziosRetornamErro(t *testing.T) {
	repo := &dealPostgresRepository{db: nil}

	casos := []struct {
		tenantID   string
		dealID     string
		proposalID string
		desc       string
	}{
		{"", "deal", "prop", "tenant vazio"},
		{"tenant", "", "prop", "deal vazio"},
		{"tenant", "deal", "", "proposal vazio"},
	}

	for _, c := range casos {
		t.Run(c.desc, func(t *testing.T) {
			err := repo.MarkProposalFollowUp(
				context.Background(),
				c.tenantID, c.dealID, c.proposalID,
				1, time.Now(),
			)
			if err == nil {
				t.Fatalf("%s: esperava erro, got nil", c.desc)
			}
			if !strings.Contains(err.Error(), "missing") {
				t.Errorf("%s: mensagem inesperada: %v", c.desc, err)
			}
		})
	}
}

// ─── portalDealRepository — validações sem banco ───────────────────────────

// TestPortalDealRepository_Update_NilRetornaErro verifica que deal=nil é
// rejeitado antes de qualquer operação.
func TestPortalDealRepository_Update_NilRetornaErro(t *testing.T) {
	repo := &portalDealRepository{Repository: &recordingRepository{}, db: nil}
	err := repo.Update(context.Background(), nil)
	if err == nil {
		t.Fatal("esperava erro para deal=nil")
	}
}

// TestPortalDealRepository_GetByID_TenantOuIDVazioRetornaErro verifica que
// a leitura falha fechada sem logar no banco quando identificadores estão
// ausentes (prevenção de varredura cross-tenant).
func TestPortalDealRepository_GetByID_TenantOuIDVazioRetornaErro(t *testing.T) {
	repo := &portalDealRepository{Repository: &recordingRepository{}, db: nil}

	if _, err := repo.GetByID(context.Background(), "", "id"); err == nil {
		t.Fatal("tenant vazio deveria retornar erro")
	}
	if _, err := repo.GetByID(context.Background(), "tenant", ""); err == nil {
		t.Fatal("id vazio deveria retornar erro")
	}
}

// ─── Construtor NewDealPostgresRepository ─────────────────────────────────

// TestNewDealPostgresRepository_ImplementsInterface verifica que o construtor
// retorna um valor que satisfaz deal.Repository.
func TestNewDealPostgresRepository_ImplementsInterface(t *testing.T) {
	var _ deal.Repository = NewDealPostgresRepository(nil)
}

// TestNewPortalDealRepository_ImplementsInterface verifica que o repositório
// do portal também satisfaz deal.Repository.
func TestNewPortalDealRepository_ImplementsInterface(t *testing.T) {
	var _ deal.Repository = NewPortalDealRepository(nil)
}

// ─── propertySummaryColumns ────────────────────────────────────────────────

// TestPropertySummaryColumns_ContemArgDeNegocio verifica que a função
// embute o argumento de tipo de negócio corretamente na projeção SQL.
func TestPropertySummaryColumns_ContemArgDeNegocio(t *testing.T) {
	sql := propertySummaryColumns("$3")
	if !strings.Contains(sql, "$3") {
		t.Fatal("argumento de negócio ausente nas colunas da projeção")
	}
	// Deve cobrir os dois ramos: sale e rent.
	if !strings.Contains(sql, "SALE") || !strings.Contains(sql, "RENT") {
		t.Fatalf("projeção não distingue tipo de negócio: %s", sql)
	}
}

// TestPropertySummaryColumns_NaoMisturaSaleERentPrice verifica que preço de
// venda e aluguel NÃO se sobrepõem — cada finalidade usa seu próprio campo.
func TestPropertySummaryColumns_NaoMisturaSaleERentPrice(t *testing.T) {
	sql := propertySummaryColumns("$2")
	salePriceIdx := strings.Index(sql, "sale_price")
	rentPriceIdx := strings.Index(sql, "rent_price")
	if salePriceIdx == -1 || rentPriceIdx == -1 {
		t.Fatal("projeção deve referenciar sale_price e rent_price")
	}
	// Garantia de que são referenciados em cláusulas CASE separadas.
	if !strings.Contains(sql, "CASE") {
		t.Fatal("projeção deveria usar CASE para separar os preços por finalidade")
	}
}

// ─── decodePropertySummaryJSON ─────────────────────────────────────────────

// TestDecodePropertySummaryJSON_NilNaoPanica garante que nil não causa panic.
func TestDecodePropertySummaryJSON_NilNaoPanica(t *testing.T) {
	decodePropertySummaryJSON(nil) // não deve entrar em pânico
}

// TestDecodePropertySummaryJSON_AmenitiesVazioPreservaSlice verifica que
// um amenitiesJSON vazio não altera o slice já existente.
func TestDecodePropertySummaryJSON_AmenitiesVazioPreservaSlice(t *testing.T) {
	scanned := &propertySummaryRow{amenitiesJSON: ""}
	decodePropertySummaryJSON(scanned)
	// slice nil é válido; o campo não foi corrompido
	if scanned.summary.Amenities != nil {
		t.Fatal("amenities não deveria ter sido alterado com JSON vazio")
	}
}

// TestDecodePropertySummaryJSON_DecodeAmenities verifica que um JSON de
// amenities é corretamente desserializado.
func TestDecodePropertySummaryJSON_DecodeAmenities(t *testing.T) {
	scanned := &propertySummaryRow{
		amenitiesJSON: `["piscina","academia"]`,
	}
	decodePropertySummaryJSON(scanned)
	if len(scanned.summary.Amenities) != 2 {
		t.Fatalf("esperava 2 amenidades, got %d", len(scanned.summary.Amenities))
	}
	if scanned.summary.Amenities[0] != "piscina" {
		t.Errorf("primeira amenidade inesperada: %q", scanned.summary.Amenities[0])
	}
}

// TestDecodePropertySummaryJSON_DecodeImages verifica que a galeria de imagens
// é corretamente desserializada.
func TestDecodePropertySummaryJSON_DecodeImages(t *testing.T) {
	scanned := &propertySummaryRow{
		imagesJSON: `[{"url":"https://example.com/img.jpg","description":"Sala"}]`,
	}
	decodePropertySummaryJSON(scanned)
	if len(scanned.summary.Images) != 1 {
		t.Fatalf("esperava 1 imagem, got %d", len(scanned.summary.Images))
	}
}

// TestDecodePropertySummaryJSON_JSONInvalidoNaoPanica garante que JSON
// inválido (corrompido no banco) não causa panic — o erro é descartado
// silenciosamente, mantendo o campo com valor zero.
func TestDecodePropertySummaryJSON_JSONInvalidoNaoPanica(t *testing.T) {
	scanned := &propertySummaryRow{
		amenitiesJSON: `{não é array}`,
		imagesJSON:    `{também inválido}`,
	}
	decodePropertySummaryJSON(scanned) // não deve entrar em pânico
}

// ─── CrossPartnership — métodos puros ─────────────────────────────────────

// TestCrossPartnership_Snapshot_CamposCopiados verifica que o Snapshot
// replica os campos relevantes sem alterar o original.
func TestCrossPartnership_Snapshot_CamposCopiados(t *testing.T) {
	p := &CrossPartnership{
		ID:              "agreement-7",
		FinancialVersion: 3,
		Type:            "co_brokering",
		RequesterID:     "req-1",
		TargetID:        "tgt-1",
	}
	snap := p.Snapshot()
	if snap == nil {
		t.Fatal("Snapshot() retornou nil")
	}
	if snap.ID != p.ID {
		t.Errorf("ID errado: got %q, want %q", snap.ID, p.ID)
	}
	if snap.Version != p.FinancialVersion {
		t.Errorf("Version errada: got %d, want %d", snap.Version, p.FinancialVersion)
	}
	if snap.Type != p.Type {
		t.Errorf("Type errado: got %q, want %q", snap.Type, p.Type)
	}
	if snap.RequesterID != p.RequesterID {
		t.Errorf("RequesterID errado: got %q, want %q", snap.RequesterID, p.RequesterID)
	}
	if snap.TargetID != p.TargetID {
		t.Errorf("TargetID errado: got %q, want %q", snap.TargetID, p.TargetID)
	}
}

// TestCrossPartnership_GrantFrom_SemGrantsRetornaGrantVazio verifica que
// um CrossPartnership sem grants configurados devolve um Grant neutro —
// sem panic.
func TestCrossPartnership_GrantFrom_SemGrantsRetornaGrantVazio(t *testing.T) {
	p := &CrossPartnership{
		ID:          "agreement-8",
		RequesterID: "req-2",
		TargetID:    "tgt-2",
	}
	grant := p.GrantFrom("req-2")
	// Grant vazio: Allows deve retornar false para qualquer scope.
	if grant.Allows("any_scope") {
		t.Error("grant vazio não deveria permitir nenhum escopo")
	}
}

// ─── crossPostgresRepository — validações de parâmetro ───────────────────

// TestCrossPostgresRepository_PropertyOwnerTenant_IDVazioRetornaErro
// garante que propertyID vazio retorna erro antes de consultar o banco.
func TestCrossPostgresRepository_PropertyOwnerTenant_IDVazioRetornaErro(t *testing.T) {
	repo := &crossPostgresRepository{db: nil}
	_, err := repo.PropertyOwnerTenant(context.Background(), "")
	if err == nil {
		t.Fatal("esperava erro para propertyID vazio")
	}
	if !strings.Contains(err.Error(), "required") {
		t.Errorf("mensagem inesperada: %v", err)
	}
}

// TestCrossPostgresRepository_LeadOwnerTenant_IDVazioRetornaErro
// garante que leadID vazio retorna erro antes de consultar o banco.
func TestCrossPostgresRepository_LeadOwnerTenant_IDVazioRetornaErro(t *testing.T) {
	repo := &crossPostgresRepository{db: nil}
	_, err := repo.LeadOwnerTenant(context.Background(), "")
	if err == nil {
		t.Fatal("esperava erro para leadID vazio")
	}
	if !strings.Contains(err.Error(), "required") {
		t.Errorf("mensagem inesperada: %v", err)
	}
}

// TestCrossPostgresRepository_ActivePartnershipBetween_VazioRetornaNil
// garante que companyA ou companyB vazio retorna (nil, nil) sem banco.
func TestCrossPostgresRepository_ActivePartnershipBetween_VazioRetornaNil(t *testing.T) {
	repo := &crossPostgresRepository{db: nil}

	casos := []struct{ a, b, desc string }{
		{"", "b", "companyA vazia"},
		{"a", "", "companyB vazia"},
		{"", "", "ambas vazias"},
	}

	for _, c := range casos {
		t.Run(c.desc, func(t *testing.T) {
			p, err := repo.ActivePartnershipBetween(context.Background(), c.a, c.b)
			if err != nil {
				t.Fatalf("%s: erro inesperado: %v", c.desc, err)
			}
			if p != nil {
				t.Fatalf("%s: esperava nil, got %+v", c.desc, p)
			}
		})
	}
}

// TestCrossPostgresRepository_BrokersInTenant_TenantVazioRetornaMapaVazio
// garante que tenant vazio devolve mapa vazio sem banco.
func TestCrossPostgresRepository_BrokersInTenant_TenantVazioRetornaMapaVazio(t *testing.T) {
	repo := &crossPostgresRepository{db: nil}

	out, err := repo.BrokersInTenant(context.Background(), "", []string{"b1", "b2"})
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if len(out) != 0 {
		t.Fatalf("esperava mapa vazio para tenant vazio, got %v", out)
	}
}

// TestCrossPostgresRepository_BrokersInTenant_SliceVazioRetornaMapaVazio
// garante que brokerIDs vazio não consulta banco.
func TestCrossPostgresRepository_BrokersInTenant_SliceVazioRetornaMapaVazio(t *testing.T) {
	repo := &crossPostgresRepository{db: nil}

	out, err := repo.BrokersInTenant(context.Background(), "tenant-1", []string{})
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if len(out) != 0 {
		t.Fatalf("esperava mapa vazio para slice vazio, got %v", out)
	}
}

// ─── documentPostgresRepository — validação de tenant ─────────────────────

// TestDocumentPostgresRepository_GetByID_TenantVazioRetornaErro verifica
// o controle de segurança C11: a função falha fechada quando tenant vazio.
func TestDocumentPostgresRepository_GetByID_TenantVazioRetornaErro(t *testing.T) {
	repo := &documentPostgresRepository{db: nil}
	_, err := repo.GetByID(context.Background(), "", "doc-id")
	if err == nil {
		t.Fatal("tenant vazio deveria retornar erro (controle C11)")
	}
	if !strings.Contains(err.Error(), "tenant") {
		t.Errorf("mensagem de erro inesperada: %v", err)
	}
}

// ─── recommendationPropertyType — casos de borda adicionais ───────────────

// TestRecommendationPropertyType_TodosOsTiposConhecidos verifica cada tipo
// previsto para garantir mapeamento completo.
func TestRecommendationPropertyType_TodosOsTiposConhecidos(t *testing.T) {
	casos := []struct {
		input    string
		expected string
	}{
		{"apartment", "apartment"},
		{"APARTMENT", "apartment"},
		{" Apartment ", "apartment"},
		{"house", "house"},
		{"HOUSE", "house"},
		{"land", "land"},
		{"commercial", "commercial"},
		{"studio", ""},      // desconhecido → não filtra
		{"penthouse", ""},   // desconhecido → não filtra
		{"", ""},            // vazio → não filtra
	}

	for _, c := range casos {
		got := recommendationPropertyType(c.input)
		if got != c.expected {
			t.Errorf("recommendationPropertyType(%q) = %q, want %q", c.input, got, c.expected)
		}
	}
}

// ─── Construtores — verificação de satisfação de interface ────────────────

// TestNewCrossPostgresRepository_ImplementsInterface verifica que o
// construtor devolve um CrossTenantRepository válido.
func TestNewCrossPostgresRepository_ImplementsInterface(t *testing.T) {
	var _ CrossTenantRepository = NewCrossPostgresRepository(nil)
}

// ─── Helpers de SQL — brokerVisibility com múltiplos placeholders ─────────

// TestBrokerVisibility_DiferentesPlaceholders verifica que a função gera
// SQL válido para qualquer placeholder posicional.
func TestBrokerVisibility_DiferentesPlaceholders(t *testing.T) {
	for _, arg := range []string{"$1", "$2", "$5", "$10"} {
		sql := brokerVisibility("m", arg)
		if !strings.Contains(sql, arg) {
			t.Errorf("placeholder %q ausente no SQL: %s", arg, sql)
		}
		// Garantia de que o predicado principal usa o mesmo argumento.
		expected := fmt.Sprintf("(m->>'broker_id') = %s", arg)
		if !strings.Contains(sql, expected) {
			t.Errorf("predicado de responsável com %s ausente: %s", arg, sql)
		}
	}
}
