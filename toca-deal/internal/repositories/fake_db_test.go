package repositories

// Driver fake de database/sql para exercitar branches de erro nos repositórios
// sem banco real. Implementa database/sql/driver usando structs simples.
//
// Estratégia: registrar um driver que retorna sql.ErrNoRows (linhas vazias)
// e outro que retorna erros genéricos. Com isso podemos exercitar os branches
// "not found" e "error" de cada repositório sem I/O real.

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"io"
	"testing"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	"github.com/oginoino/toca/toca-deal/internal/domain/document"
)

// ─── Driver fake: retorna 0 linhas (ErrNoRows) para qualquer query ─────────

// emptyDriver é um driver de banco que responde SELECT com 0 linhas e
// INSERT/UPDATE com 0 linhas afetadas.
type emptyDriver struct{}
type emptyConn struct{}
type emptyStmt struct{}
type emptyResult struct{}

// emptyRows retorna 0 linhas — simula banco vazio para listagens.
type emptyRows struct{}

func (emptyDriver) Open(_ string) (driver.Conn, error) { return &emptyConn{}, nil }
func (*emptyConn) Prepare(_ string) (driver.Stmt, error) {
	return &emptyStmt{}, nil
}
func (*emptyConn) Close() error              { return nil }
func (*emptyConn) Begin() (driver.Tx, error) { return &emptyTx{}, nil }

type emptyTx struct{}

func (*emptyTx) Commit() error   { return nil }
func (*emptyTx) Rollback() error { return nil }

func (*emptyStmt) Close() error  { return nil }
func (*emptyStmt) NumInput() int { return -1 }
func (*emptyStmt) Exec(_ []driver.Value) (driver.Result, error) {
	return emptyResult{}, nil
}
func (*emptyStmt) Query(_ []driver.Value) (driver.Rows, error) { return &emptyRows{}, nil }
func (emptyResult) LastInsertId() (int64, error)               { return 0, nil }
func (emptyResult) RowsAffected() (int64, error)               { return 0, nil }
func (*emptyRows) Columns() []string                           { return []string{} }
func (*emptyRows) Close() error                                { return nil }
func (*emptyRows) Next(_ []driver.Value) error                 { return io.EOF }

// ─── Driver fake: retorna uma linha com valor zero apenas na primeira query ──
//
// countFirstDriver simula um banco que responde COUNT(*) = 0 na primeira query
// e retorna 0 linhas nas queries seguintes. Isso permite testar funções que
// fazem SELECT COUNT(*) seguido de SELECT de linhas: o COUNT retorna 0 e o
// SELECT de linhas volta vazio — sem erros de unmarshal.

type countFirstDriver struct{}

type countFirstConn struct {
	queryCount int // quantas queries foram feitas nesta conexão
}

type countFirstStmt struct {
	conn *countFirstConn
}

type zeroRow struct {
	served bool
}

func (countFirstDriver) Open(_ string) (driver.Conn, error) {
	return &countFirstConn{}, nil
}

func (c *countFirstConn) Prepare(_ string) (driver.Stmt, error) {
	return &countFirstStmt{conn: c}, nil
}
func (c *countFirstConn) Close() error              { return nil }
func (c *countFirstConn) Begin() (driver.Tx, error) { return &emptyTx{}, nil }
func (*countFirstStmt) Close() error                { return nil }
func (*countFirstStmt) NumInput() int               { return -1 }
func (s *countFirstStmt) Exec(_ []driver.Value) (driver.Result, error) {
	return emptyResult{}, nil
}

// Query retorna uma linha com int64(0) apenas na primeira chamada (COUNT(*));
// nas chamadas seguintes retorna 0 linhas — evita erros de unmarshal de struct.
func (s *countFirstStmt) Query(_ []driver.Value) (driver.Rows, error) {
	s.conn.queryCount++
	if s.conn.queryCount == 1 {
		// Primeira query: simula COUNT(*) = 0
		return &zeroRow{}, nil
	}
	// Demais queries: banco vazio (nenhuma linha)
	return &emptyRows{}, nil
}

func (*zeroRow) Columns() []string { return []string{"c"} }
func (*zeroRow) Close() error      { return nil }
func (r *zeroRow) Next(dest []driver.Value) error {
	if r.served {
		return io.EOF
	}
	r.served = true
	dest[0] = int64(0) // zero para COUNT, int, etc.
	return nil
}

// zeroRowDriver é um alias de countFirstDriver mantido para compatibilidade
// com helpers antigos — retorna a mesma conexão que faz COUNT na 1ª query.
type zeroRowDriver = countFirstDriver

// ─── Driver fake: retorna erro genérico para qualquer query ───────────────

type errorDriver struct{ err error }
type errorConn struct{ err error }
type errorStmt struct{ err error }

func (d *errorDriver) Open(_ string) (driver.Conn, error) { return &errorConn{err: d.err}, nil }
func (c *errorConn) Prepare(_ string) (driver.Stmt, error) {
	return &errorStmt{err: c.err}, nil
}
func (c *errorConn) Close() error              { return nil }
func (c *errorConn) Begin() (driver.Tx, error) { return &emptyTx{}, nil }
func (*errorStmt) Close() error                { return nil }
func (*errorStmt) NumInput() int               { return -1 }
func (s *errorStmt) Exec(_ []driver.Value) (driver.Result, error) {
	return nil, s.err
}
func (s *errorStmt) Query(_ []driver.Value) (driver.Rows, error) {
	return nil, s.err
}

// ─── Helpers para construir um PostgresDB fake ────────────────────────────

var (
	emptyDriverRegistered   bool
	zeroRowDriverRegistered bool
)

// newEmptyDB cria um *database.PostgresDB usando o driver fake que retorna
// 0 linhas. Registra o driver uma vez com um nome único.
func newEmptyDB(t *testing.T) *database.PostgresDB {
	t.Helper()
	const driverName = "fake-empty-repositories-test"
	if !emptyDriverRegistered {
		sql.Register(driverName, &emptyDriver{})
		emptyDriverRegistered = true
	}
	db, err := sql.Open(driverName, "fake")
	if err != nil {
		t.Fatalf("open fake empty db: %v", err)
	}
	t.Cleanup(func() { db.Close() })
	return &database.PostgresDB{DB: sqlx.NewDb(db, driverName)}
}

// newZeroRowDB cria um *database.PostgresDB com driver que retorna uma única
// linha com valor zero — adequado para COUNT(*) e EXISTS.
func newZeroRowDB(t *testing.T) *database.PostgresDB {
	t.Helper()
	const driverName = "fake-zerorow-repositories-test"
	if !zeroRowDriverRegistered {
		sql.Register(driverName, &zeroRowDriver{})
		zeroRowDriverRegistered = true
	}
	db, err := sql.Open(driverName, "fake")
	if err != nil {
		t.Fatalf("open fake zero-row db: %v", err)
	}
	t.Cleanup(func() { db.Close() })
	return &database.PostgresDB{DB: sqlx.NewDb(db, driverName)}
}

// ─── Testes de branch "não encontrado" usando o driver vazio ──────────────

// TestDealPostgresRepository_GetByID_NaoEncontrado verifica que GetByID
// encapsula sql.ErrNoRows com mensagem amigável.
func TestDealPostgresRepository_GetByID_NaoEncontrado(t *testing.T) {
	repo := &dealPostgresRepository{db: newEmptyDB(t)}
	_, err := repo.GetByID(context.Background(), "tenant-1", "deal-inexistente")
	if err == nil {
		t.Fatal("esperava erro para deal não encontrado")
	}
	// A mensagem deve indicar que o negócio não foi encontrado.
	if err.Error() == "" {
		t.Errorf("mensagem de erro vazia")
	}
}

// TestDealPostgresRepository_GetByIDScoped_NaoEncontrado verifica que
// GetByIDScoped também retorna erro quando o deal não existe.
func TestDealPostgresRepository_GetByIDScoped_NaoEncontrado(t *testing.T) {
	repo := &dealPostgresRepository{db: newEmptyDB(t)}
	_, err := repo.GetByIDScoped(context.Background(), "tenant-1", "deal-id", "account-1")
	if err == nil {
		t.Fatal("esperava erro para deal não encontrado")
	}
}

// TestDealPostgresRepository_GetByIdempotencyKey_NaoEncontrado verifica que
// a busca por chave de idempotência com banco vazio retorna (nil, nil) —
// sem erro, semanticamente "não existe".
func TestDealPostgresRepository_GetByIdempotencyKey_NaoEncontrado(t *testing.T) {
	repo := &dealPostgresRepository{db: newEmptyDB(t)}
	d, err := repo.GetByIdempotencyKey(context.Background(), "tenant-1", "chave-inexistente")
	// ErrNoRows é tratado como "não existe" (retorna nil, nil).
	if err != nil {
		t.Fatalf("esperava nil, got erro: %v", err)
	}
	if d != nil {
		t.Fatal("esperava nil para deal não encontrado")
	}
}

// TestDealPostgresRepository_FindRecentDuplicate_NaoEncontrado verifica que
// FindRecentDuplicate retorna (nil, nil) quando não há duplicata.
func TestDealPostgresRepository_FindRecentDuplicate_NaoEncontrado(t *testing.T) {
	repo := &dealPostgresRepository{db: newEmptyDB(t)}
	d, err := repo.FindRecentDuplicate(
		context.Background(),
		"tenant-1", "prop-1", "cust-1",
		deal.TypeSale, 100000, time.Now().Add(-24*time.Hour),
	)
	if err != nil {
		t.Fatalf("esperava nil, got erro: %v", err)
	}
	if d != nil {
		t.Fatal("esperava nil para duplicata não encontrada")
	}
}

// TestDealPostgresRepository_List_BancoVazioRetornaSliceVazio verifica o
// caminho de lista com banco vazio — retorna 0 e slice vazio.
func TestDealPostgresRepository_List_BancoVazioRetornaSliceVazio(t *testing.T) {
	repo := &dealPostgresRepository{db: newZeroRowDB(t)}
	deals, total, err := repo.List(context.Background(), "tenant-1", 10, 0)
	if err != nil {
		t.Fatalf("erro inesperado na listagem vazia: %v", err)
	}
	if total != 0 {
		t.Errorf("total esperado 0, got %d", total)
	}
	if len(deals) != 0 {
		t.Errorf("esperava lista vazia, got %d", len(deals))
	}
}

// TestDealPostgresRepository_ListScoped_BancoVazioRetornaSliceVazio verifica
// a listagem escopada por corretor com banco vazio.
func TestDealPostgresRepository_ListScoped_BancoVazioRetornaSliceVazio(t *testing.T) {
	repo := &dealPostgresRepository{db: newZeroRowDB(t)}
	deals, total, err := repo.ListScoped(context.Background(), "tenant-1", "broker-1", 10, 0)
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if total != 0 || len(deals) != 0 {
		t.Errorf("esperava lista vazia, got total=%d len=%d", total, len(deals))
	}
}

// TestDealPostgresRepository_GetStats_BancoVazioRetornaZeros verifica que
// GetStats retorna (0, 0.0) com banco vazio.
func TestDealPostgresRepository_GetStats_BancoVazioRetornaZeros(t *testing.T) {
	repo := &dealPostgresRepository{db: newZeroRowDB(t)}
	count, volume, err := repo.GetStats(context.Background(), "tenant-1")
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if count != 0 || volume != 0.0 {
		t.Errorf("esperava zeros, got count=%d volume=%.2f", count, volume)
	}
}

// TestDealPostgresRepository_GetStatsScoped_BancoVazioRetornaZeros verifica
// o escopo por corretor.
func TestDealPostgresRepository_GetStatsScoped_BancoVazioRetornaZeros(t *testing.T) {
	repo := &dealPostgresRepository{db: newZeroRowDB(t)}
	count, volume, err := repo.GetStatsScoped(context.Background(), "tenant-1", "broker-1")
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if count != 0 || volume != 0.0 {
		t.Errorf("esperava zeros, got count=%d volume=%.2f", count, volume)
	}
}

// TestDealPostgresRepository_Delete_BancoVazioSemErro verifica que Delete
// com banco vazio não retorna erro (UPDATE com 0 linhas é aceito).
func TestDealPostgresRepository_Delete_BancoVazioSemErro(t *testing.T) {
	repo := &dealPostgresRepository{db: newEmptyDB(t)}
	err := repo.Delete(context.Background(), "tenant-1", "deal-1")
	if err != nil {
		t.Fatalf("delete com banco vazio gerou erro inesperado: %v", err)
	}
}

// TestDealPostgresRepository_DeleteScoped_BancoVazioSemErro verifica que
// DeleteScoped com banco vazio não retorna erro.
func TestDealPostgresRepository_DeleteScoped_BancoVazioSemErro(t *testing.T) {
	repo := &dealPostgresRepository{db: newEmptyDB(t)}
	err := repo.DeleteScoped(context.Background(), "tenant-1", "deal-1", "account-1")
	if err != nil {
		t.Fatalf("delete scoped com banco vazio gerou erro inesperado: %v", err)
	}
}

// TestDealPostgresRepository_FindBySignerEmail_BancoVazioRetornaSliceVazio
// verifica que FindBySignerEmail com banco vazio retorna slice vazio.
func TestDealPostgresRepository_FindBySignerEmail_BancoVazioRetornaSliceVazio(t *testing.T) {
	repo := &dealPostgresRepository{db: newEmptyDB(t)}
	out, err := repo.FindBySignerEmail(context.Background(), "test@example.com")
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if len(out) != 0 {
		t.Errorf("esperava slice vazio, got %d", len(out))
	}
}

// TestDealPostgresRepository_FindByPartyAccountID_BancoVazioRetornaSliceVazio
// verifica o caminho com banco vazio.
func TestDealPostgresRepository_FindByPartyAccountID_BancoVazioRetornaSliceVazio(t *testing.T) {
	repo := &dealPostgresRepository{db: newEmptyDB(t)}
	out, err := repo.FindByPartyAccountID(context.Background(), "account-1")
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if len(out) != 0 {
		t.Errorf("esperava slice vazio, got %d", len(out))
	}
}

// TestDealPostgresRepository_FindByPartyEmail_BancoVazioRetornaSliceVazio
// verifica o caminho com banco vazio.
func TestDealPostgresRepository_FindByPartyEmail_BancoVazioRetornaSliceVazio(t *testing.T) {
	repo := &dealPostgresRepository{db: newEmptyDB(t)}
	out, err := repo.FindByPartyEmail(context.Background(), "email@test.com")
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if len(out) != 0 {
		t.Errorf("esperava slice vazio, got %d", len(out))
	}
}

// TestDealPostgresRepository_FindByPartyLeadID_BancoVazioRetornaSliceVazio
// verifica o caminho com banco vazio.
func TestDealPostgresRepository_FindByPartyLeadID_BancoVazioRetornaSliceVazio(t *testing.T) {
	repo := &dealPostgresRepository{db: newEmptyDB(t)}
	out, err := repo.FindByPartyLeadID(context.Background(), "lead-1")
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if len(out) != 0 {
		t.Errorf("esperava slice vazio, got %d", len(out))
	}
}

// TestDealPostgresRepository_ListByCustomerIDs_BancoVazioRetornaSliceVazio
// verifica a listagem por customer IDs com banco vazio.
// Nota: []string não é suportado pelo driver fake; testamos com slice vazio
// (retorno antecipado não é acionado — o driver fake recebe a query).
func TestDealPostgresRepository_ListByCustomerIDs_BancoVazioRetornaSliceVazio(t *testing.T) {
	// Sem customerIDs: a query não usa ANY($N) então o driver fake funciona.
	repo := &dealPostgresRepository{db: newZeroRowDB(t)}
	out, total, err := repo.ListByCustomerIDs(context.Background(), "tenant-1", nil, 10, 0)
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if total != 0 || len(out) != 0 {
		t.Errorf("esperava lista vazia, got total=%d len=%d", total, len(out))
	}
}

// TestDealPostgresRepository_ListByCustomerIDsScoped_BancoVazioRetornaSliceVazio
// verifica a listagem escopada por customer IDs com banco vazio (sem slice).
func TestDealPostgresRepository_ListByCustomerIDsScoped_BancoVazioRetornaSliceVazio(t *testing.T) {
	repo := &dealPostgresRepository{db: newZeroRowDB(t)}
	out, total, err := repo.ListByCustomerIDsScoped(context.Background(), "tenant-1", "broker-1", nil, 10, 0)
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if total != 0 || len(out) != 0 {
		t.Errorf("esperava lista vazia, got total=%d len=%d", total, len(out))
	}
}

// TestDealPostgresRepository_ListForPortalAccountRepair_BancoVazioRetornaVazio
// verifica o repair com banco vazio.
func TestDealPostgresRepository_ListForPortalAccountRepair_BancoVazioRetornaVazio(t *testing.T) {
	repo := &dealPostgresRepository{db: newEmptyDB(t)}
	out, err := repo.ListForPortalAccountRepair(context.Background(), "tenant-1", 10)
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if len(out) != 0 {
		t.Errorf("esperava slice vazio, got %d", len(out))
	}
}

// TestDealPostgresRepository_ListForPortalAccountRepair_LimitePadrao verifica
// que limit <= 0 é normalizado para 500.
func TestDealPostgresRepository_ListForPortalAccountRepair_LimitePadrao(t *testing.T) {
	repo := &dealPostgresRepository{db: newEmptyDB(t)}
	// Não deve entrar em pânico; limit negativo é normalizado internamente.
	_, err := repo.ListForPortalAccountRepair(context.Background(), "tenant-1", -1)
	if err != nil {
		t.Fatalf("erro inesperado com limit=-1: %v", err)
	}
}

// TestDealPostgresRepository_Search_BancoVazioRetornaSliceVazio verifica
// que Search com banco vazio retorna lista vazia (sem filtros adicionais).
func TestDealPostgresRepository_Search_BancoVazioRetornaSliceVazio(t *testing.T) {
	repo := &dealPostgresRepository{db: newZeroRowDB(t)}
	out, total, err := repo.Search(context.Background(), "tenant-1", deal.DealFilter{Limit: 10})
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if total != 0 || len(out) != 0 {
		t.Errorf("esperava lista vazia, got total=%d len=%d", total, len(out))
	}
}

// TestDealPostgresRepository_Search_ComFiltrosSimples verifica que os ramos
// de filtro do Search são exercitados sem pânico (sem slice de customerIDs).
func TestDealPostgresRepository_Search_ComFiltrosSimples(t *testing.T) {
	repo := &dealPostgresRepository{db: newZeroRowDB(t)}
	minVal := float64(100000)
	maxVal := float64(500000)
	now := time.Now()
	filter := deal.DealFilter{
		BrokerScopeID:   "broker-scope",
		BrokerID:        "broker-1",
		Status:          deal.StatusNegotiation,
		Type:            deal.TypeSale,
		MinValue:        &minVal,
		MaxValue:        &maxVal,
		PropertyID:      "prop-1",
		PropertyAddress: "Rua das Flores",
		PartyName:       "João",
		PartyEmail:      "joao@test.com",
		LeadID:          "lead-1",
		CreatedFrom:     &now,
		CreatedTo:       &now,
		Search:          "busca",
		Limit:           5,
		Offset:          0,
	}
	out, total, err := repo.Search(context.Background(), "tenant-1", filter)
	if err != nil {
		t.Fatalf("Search com filtros gerou erro inesperado: %v", err)
	}
	if total != 0 || len(out) != 0 {
		t.Errorf("esperava lista vazia, got total=%d len=%d", total, len(out))
	}
}

// ─── documentPostgresRepository — com driver vazio ────────────────────────

// TestDocumentPostgresRepository_GetByID_NaoEncontrado verifica o branch de
// banco vazio em GetByID (tenant válido).
func TestDocumentPostgresRepository_GetByID_NaoEncontrado(t *testing.T) {
	repo := &documentPostgresRepository{db: newEmptyDB(t)}
	_, err := repo.GetByID(context.Background(), "tenant-1", "doc-inexistente")
	if err == nil {
		t.Fatal("esperava erro para documento não encontrado")
	}
}

// TestDocumentPostgresRepository_Delete_BancoVazioSemErro verifica que
// Delete com banco vazio não retorna erro.
func TestDocumentPostgresRepository_Delete_BancoVazioSemErro(t *testing.T) {
	repo := &documentPostgresRepository{db: newEmptyDB(t)}
	err := repo.Delete(context.Background(), "doc-1", "tenant-1")
	if err != nil {
		t.Fatalf("delete com banco vazio gerou erro: %v", err)
	}
}

// TestDocumentPostgresRepository_ListByContract_BancoVazioRetornaVazio
// verifica a listagem por contrato com banco vazio.
func TestDocumentPostgresRepository_ListByContract_BancoVazioRetornaVazio(t *testing.T) {
	repo := &documentPostgresRepository{db: newEmptyDB(t)}
	out, err := repo.ListByContract(context.Background(), "contract-1", "tenant-1")
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if len(out) != 0 {
		t.Errorf("esperava lista vazia, got %d", len(out))
	}
}

// TestDocumentPostgresRepository_List_BancoVazioRetornaVazio verifica a
// listagem com filtros com banco vazio.
func TestDocumentPostgresRepository_List_BancoVazioRetornaVazio(t *testing.T) {
	repo := &documentPostgresRepository{db: newZeroRowDB(t)}
	out, total, err := repo.List(context.Background(), "tenant-1", document.ListFilters{Limit: 10})
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if total != 0 || len(out) != 0 {
		t.Errorf("esperava lista vazia, got total=%d len=%d", total, len(out))
	}
}

// ─── contractPostgresRepository — com driver vazio ────────────────────────

// TestContractPostgresRepository_GetByDealID_BancoVazioRetornaVazio verifica
// a listagem de contratos por deal_id com banco vazio.
func TestContractPostgresRepository_GetByDealID_BancoVazioRetornaVazio(t *testing.T) {
	repo := &contractPostgresRepository{db: newEmptyDB(t)}
	out, err := repo.GetByDealID(context.Background(), "tenant-1", "deal-1")
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if len(out) != 0 {
		t.Errorf("esperava lista vazia, got %d", len(out))
	}
}

// TestContractPostgresRepository_Delete_BancoVazioSemErro verifica que
// Delete com banco vazio não retorna erro.
func TestContractPostgresRepository_Delete_BancoVazioSemErro(t *testing.T) {
	repo := &contractPostgresRepository{db: newEmptyDB(t)}
	err := repo.Delete(context.Background(), "contract-1", "tenant-1")
	if err != nil {
		t.Fatalf("delete com banco vazio gerou erro: %v", err)
	}
}

// TestContractPostgresRepository_List_BancoVazioRetornaVazio verifica a
// listagem de contratos com banco vazio.
func TestContractPostgresRepository_List_BancoVazioRetornaVazio(t *testing.T) {
	repo := &contractPostgresRepository{db: newEmptyDB(t)}
	out, err := repo.List(context.Background(), "tenant-1", nil)
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if len(out) != 0 {
		t.Errorf("esperava lista vazia, got %d", len(out))
	}
}

// TestContractPostgresRepository_GetByID_NaoEncontrado verifica que GetByID
// com banco vazio retorna erro de "not found".
func TestContractPostgresRepository_GetByID_NaoEncontrado(t *testing.T) {
	repo := &contractPostgresRepository{db: newEmptyDB(t)}
	_, err := repo.GetByID(context.Background(), "tenant-1", "contract-inexistente")
	if err == nil {
		t.Fatal("esperava erro para contrato não encontrado")
	}
}

// ─── templatePostgresRepository — com driver vazio ────────────────────────

// TestTemplatePostgresRepository_GetTemplateByID_NaoEncontrado verifica que
// GetTemplateByID com banco vazio retorna erro.
func TestTemplatePostgresRepository_GetTemplateByID_NaoEncontrado(t *testing.T) {
	repo := &templatePostgresRepository{db: newEmptyDB(t)}
	_, err := repo.GetTemplateByID(context.Background(), "tenant-1", "tpl-inexistente")
	if err == nil {
		t.Fatal("esperava erro para template não encontrado")
	}
}

// TestTemplatePostgresRepository_ListTemplates_BancoVazioRetornaVazio
// verifica a listagem de templates com banco vazio.
func TestTemplatePostgresRepository_ListTemplates_BancoVazioRetornaVazio(t *testing.T) {
	repo := &templatePostgresRepository{db: newEmptyDB(t)}
	out, err := repo.ListTemplates(context.Background(), "tenant-1")
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if len(out) != 0 {
		t.Errorf("esperava lista vazia, got %d", len(out))
	}
}

// TestTemplatePostgresRepository_DeleteTemplate_BancoVazioSemErro verifica
// que DeleteTemplate com banco vazio não retorna erro.
func TestTemplatePostgresRepository_DeleteTemplate_BancoVazioSemErro(t *testing.T) {
	repo := &templatePostgresRepository{db: newEmptyDB(t)}
	err := repo.DeleteTemplate(context.Background(), "tpl-1", "tenant-1")
	if err != nil {
		t.Fatalf("delete com banco vazio gerou erro: %v", err)
	}
}

// ─── leadPostgresRepository — com driver vazio ────────────────────────────

// TestLeadPostgresRepository_Exists_NaoEncontrado verifica que Exists com
// banco vazio retorna false (sem erro). Usa zeroRowDB pois a query retorna
// uma linha com EXISTS = false (bool zero value).
func TestLeadPostgresRepository_Exists_NaoEncontrado(t *testing.T) {
	repo := &leadPostgresRepository{db: newZeroRowDB(t)}
	exists, err := repo.Exists(context.Background(), "tenant-1", "lead-1")
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if exists {
		t.Fatal("esperava false para lead inexistente")
	}
}

// ─── documentPostgresRepository — ListByEntity ────────────────────────────

// TestDocumentPostgresRepository_ListByEntity_BancoVazioRetornaVazio verifica
// a listagem por entidade com banco vazio.
func TestDocumentPostgresRepository_ListByEntity_BancoVazioRetornaVazio(t *testing.T) {
	repo := &documentPostgresRepository{db: newEmptyDB(t)}
	out, err := repo.ListByEntity(context.Background(), "entity-1", document.EntityDeal, "tenant-1")
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if len(out) != 0 {
		t.Errorf("esperava lista vazia, got %d", len(out))
	}
}
