package repositories

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca/pkg/config"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/timeutil"
)

// Integração (roda com RLS_PROBE_URI_APP/RLS_PROBE_URI_SERVICE): o caixa diário
// precisa agrupar pelo DIA CIVIL no fuso configurado, não pelo dia UTC.
//
// Regressão medida no beta em 01/10/2026 00:55 UTC: com o banco em UTC e o
// operador em Brasília (UTC-3), `DATE_TRUNC('day', now())` devolvia 01/10
// enquanto o dia civil local ainda era 30/09. Um recebimento às 23h30 do dia
// 30/09 (02h30 UTC de 01/10) aparecia no dia — e no MÊS — seguinte nos
// relatórios.
func TestCashFlowByDayGroupsByConfiguredTimezone(t *testing.T) {
	appURI := os.Getenv("RLS_PROBE_URI_APP")
	svcURI := os.Getenv("RLS_PROBE_URI_SERVICE")
	if appURI == "" || svcURI == "" {
		t.Skip("defina RLS_PROBE_URI_APP e RLS_PROBE_URI_SERVICE")
	}
	ctx := context.Background()
	db, err := database.ConnectPostgres(ctx, config.DatabaseConfig{URI: appURI, ServiceURI: svcURI, MaxPoolSize: 4, MinPoolSize: 0})
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()

	tenantID := uuid.NewString()
	txID := uuid.NewString()
	defer func() {
		_ = db.ExecService(ctx, `DELETE FROM financial.transactions WHERE tenant_id::text = $1::text`, tenantID)
	}()

	// 30/09/2026 23:30 em Brasília = 01/10/2026 02:30 UTC: o caso que separa os
	// dois agrupamentos.
	localEvening := time.Date(2026, 9, 30, 23, 30, 0, 0, timeutil.Location())
	if got := localEvening.UTC().Format(time.RFC3339); got != "2026-10-01T02:30:00Z" {
		t.Fatalf("premissa do teste quebrou: instante local = %s", got)
	}

	metadata := `{
		"id": "` + txID + `",
		"tenant_id": "` + tenantID + `",
		"type": "receita",
		"status": "PAID",
		"value": 100.00,
		"description": "Recebimento de teste (virada do dia)",
		"payment_date": "` + localEvening.Format(time.RFC3339) + `"
	}`
	if err := db.ExecService(ctx, `INSERT INTO financial.transactions (id, tenant_id, metadata) VALUES ($1, $2, $3)`,
		txID, tenantID, metadata); err != nil {
		t.Fatalf("inserir transação de teste: %v", err)
	}

	repo := NewFinancialReportPostgresRepository(db)
	from := time.Date(2026, 9, 1, 0, 0, 0, 0, timeutil.Location())
	to := time.Date(2026, 10, 31, 23, 59, 59, 0, timeutil.Location())
	// O repositório lê pelo pool de aplicação: sob RLS a consulta só enxerga o
	// tenant que está no contexto (as claims são injetadas no checkout).
	tenantCtx := pkgcontext.WithTenantID(ctx, tenantID)
	entries, err := repo.CashFlowByDay(tenantCtx, tenantID, from, to)
	if err != nil {
		t.Fatalf("CashFlowByDay: %v", err)
	}

	var day string
	for _, entry := range entries {
		if entry.InflowCents > 0 {
			day = entry.Period
		}
	}
	if day == "" {
		t.Fatalf("nenhum bucket com entrada para o tenant de teste: %+v", entries)
	}
	if day != "2026-09-30" {
		t.Errorf("bucket = %s, want 2026-09-30 (dia civil em %s; em UTC seria 2026-10-01)",
			day, timeutil.TimezoneName())
	}
}
