// Diagnóstico: executa o MESMO `Select` do checkout de assinatura (código real,
// mesmo provedor e mesmas credenciais) para um tenant SINTÉTICO — nenhum cliente
// é afetado — e imprime o erro exato que a tela devolve como 409/503.
//
// Uso:
//
//	DATABASE_URI_SERVICE=... PAYMENT_GATEWAY_API_KEY=... ABACATEPAY_DEV_MODE=false \
//	PUBLIC_FRONTEND_URL=https://app.suitee.com.br \
//	  go run ./cmd/diag-subscription-checkout <tier> <ciclo>
package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/database"
	ps "github.com/oginoino/toca/toca-financial/internal/domain/platform_subscription"
	"github.com/oginoino/toca/toca-financial/internal/providers"
	"github.com/oginoino/toca/toca-financial/internal/repositories"
	"github.com/oginoino/toca/toca-financial/internal/services"
)

func main() {
	tier := "pro"
	ciclo := "MONTHLY"
	if len(os.Args) > 1 {
		tier = os.Args[1]
	}
	if len(os.Args) > 2 {
		ciclo = os.Args[2]
	}

	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()

	pgDB, err := database.ConnectPostgres(ctx, config.DatabaseConfig{URI: os.Getenv("DATABASE_URI_SERVICE")})
	if err != nil {
		fmt.Fprintln(os.Stderr, "banco:", err)
		os.Exit(2)
	}
	defer pgDB.Close()

	dev := os.Getenv("ABACATEPAY_DEV_MODE") == "true"
	svc := &services.PlatformSubscriptionService{
		Repo:      repositories.NewPlatformSubscriptionRepository(pgDB),
		Provider:  providers.NewAbacateSubscriptionProvider(os.Getenv("PAYMENT_GATEWAY_API_KEY"), dev),
		ReturnURL: os.Getenv("PUBLIC_FRONTEND_URL") + "/assinatura",
		DevMode:   dev,
		Enabled:   true,
	}

	// Tenant sintético: existe só para o fluxo ter escopo. Nenhum dado de
	// cliente é tocado além da linha de diagnóstico criada aqui.
	tenant := uuid.NewString()
	fmt.Printf("tenant sintético: %s | oferta: %s/%s | devMode=%v\n\n", tenant, tier, ciclo, dev)

	state, err := svc.Select(ctx, tenant, tier, ciclo)
	switch {
	case err == nil:
		fmt.Printf("SUCESSO: checkout %s status=%s url=%s\n", state.Checkout.ID, state.Status, state.Checkout.URL)
	case errors.Is(err, ps.ErrConflict):
		fmt.Printf("409 CONFLITO: %v\n", err)
	case errors.Is(err, ps.ErrNotFound):
		fmt.Printf("409 NÃO ENCONTRADO: %v\n", err)
	case errors.Is(err, ps.ErrMethodUnavailable):
		fmt.Printf("409 CONTA SEM COBRANÇA RECORRENTE: %v\n", err)
		fmt.Println("  -> habilite CARD (ou PIX Automático) para a loja no painel do AbacatePay; repetir não resolve")
	case errors.Is(err, ps.ErrUnavailable):
		fmt.Printf("503 INDISPONÍVEL: %v\n", err)
	default:
		fmt.Printf("ERRO NÃO MAPEADO: %v\n", err)
	}

	// Limpeza: apaga a linha do tenant sintético.
	if _, err := pgDB.Exec(ctx, "DELETE FROM financial.platform_subscriptions WHERE tenant_id=$1", tenant); err != nil {
		fmt.Fprintln(os.Stderr, "limpeza:", err)
	} else {
		fmt.Println("linha do tenant sintético removida")
	}
}
