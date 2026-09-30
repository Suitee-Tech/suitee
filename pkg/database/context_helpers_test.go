package database

import (
	"os"
	"regexp"
	"strings"
	"testing"
)

// Guarda estrutural: `PostgresDB` embute `*sqlx.DB`, então se o pacote deixar de
// declarar `QueryContext`/`QueryRowContext`/`ExecContext`, os métodos PROMOVIDOS
// do pool de aplicação voltam a ser usados — e os repositórios (que escrevem
// `r.db.QueryRowContext(ctx, ...)`) passariam a ignorar a transação do ctx,
// fazendo `RunInServiceContext` virar decoração silenciosa. Foi exatamente o
// defeito medido no beta em 2026-09-30 (ver o teste de integração).
func TestContextHelpersAreDeclaredOnPostgresDB(t *testing.T) {
	source, err := os.ReadFile("postgres.go")
	if err != nil {
		t.Fatal(err)
	}
	for _, method := range []string{"QueryContext", "QueryRowContext", "ExecContext"} {
		pattern := regexp.MustCompile(`func \(p \*PostgresDB\) ` + method + `\(`)
		if !pattern.Match(source) {
			t.Errorf("pkg/database não declara %s em PostgresDB: o método promovido do *sqlx.DB (pool de aplicação) voltaria a valer e a transação do ctx seria ignorada", method)
		}
	}
	if !strings.Contains(string(source), "func (p *PostgresDB) QueryRowContext(ctx context.Context") {
		t.Error("assinatura de QueryRowContext mudou; confirme se continua tx-aware")
	}
	// Depois desta rodada os helpers não escolhem o pool inline: passam pelo
	// `executor`, que decide transação do ctx → escopo de serviço → pool de
	// aplicação. Se alguém voltar a chamar p.DB direto, os dois caminhos
	// (RunInServiceContext e WithServiceScope) morrem em silêncio.
	for _, method := range []string{"QueryContext", "QueryRowContext", "ExecContext"} {
		pattern := regexp.MustCompile(`func \(p \*PostgresDB\) ` + method + `\(ctx context.Context[^\{]*\{\s*return p\.executor\(ctx\)`)
		if !pattern.Match(source) {
			t.Errorf("%s não delega para p.executor(ctx): a escolha do pool (tx / escopo de serviço / app) precisa ficar num lugar só", method)
		}
	}
	if !strings.Contains(string(source), "if ServiceScopeFromCtx(ctx) {") {
		t.Error("executor não considera ServiceScopeFromCtx: consumidores sem JWT voltariam a ler com o pool de aplicação sob RLS")
	}
	// RunInTx também precisa respeitar o escopo: abrir a transação no pool de
	// aplicação sob RLS faz o UPDATE afetar 0 linhas (ErrConcurrentModification
	// no caminho de assinatura) e, com o marcador ativo, os acessos ctx-based
	// dentro do callback commitariam fora da transação.
	runInTx := regexp.MustCompile(`(?s)func \(p \*PostgresDB\) RunInTx\(.*?\n}`).FindString(string(source))
	if runInTx == "" {
		t.Fatal("RunInTx não encontrado em postgres.go")
	}
	if !strings.Contains(runInTx, "ServiceScopeFromCtx(ctx)") {
		t.Error("RunInTx ignora ServiceScopeFromCtx: a transação abriria no pool de aplicação mesmo em contexto de serviço")
	}
	if !strings.Contains(runInTx, "p.serviceDB") {
		t.Error("RunInTx precisa abrir a transação no pool service-role quando o contexto está marcado")
	}
}
