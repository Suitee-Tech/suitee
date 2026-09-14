package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/health"
	pkgmw "github.com/oginoino/toca/pkg/middleware"
	"github.com/oginoino/toca/pkg/tracing"
	"github.com/oginoino/toca/toca-signature/internal/api/v1/routes"
	"github.com/oginoino/toca/toca-signature/internal/clicksign"
	"github.com/oginoino/toca/toca-signature/internal/domain/credential"
	"github.com/oginoino/toca/toca-signature/internal/pdf"
	"github.com/oginoino/toca/toca-signature/internal/repository"
	"github.com/oginoino/toca/toca-signature/internal/service"
)

// @title           Toca Signature API
// @version         1.0
// @description     Signature service (Clicksign integration) for the Toca ecosystem
// @termsOfService  http://swagger.io/terms/

// @contact.name   API Support
// @contact.email  support@suitee.com.br

// @license.name  Apache 2.0
// @license.url   http://www.apache.org/licenses/LICENSE-2.0.html

// @host      localhost:8093
// @BasePath  /api/v1

// @securityDefinitions.apikey BearerAuth
// @in header
// @name Authorization

func main() {
	shutdown, err := tracing.InitProvider("toca-signature")
	if err == nil {
		defer func() { _ = shutdown(context.Background()) }()
	} else {
		log.Printf("Failed to initialize OpenTelemetry: %v", err)
	}

	cfg := config.LoadBaseConfig()

	pgDB, err := database.ConnectPostgres(context.Background(), cfg.Database)
	if err != nil {
		log.Fatalf("Failed to connect to Postgres: %v", err)
	}
	defer pgDB.Close()
	log.Printf("Connected to Postgres database: %s", cfg.Database.Name)

	// Event bus — required for publishing signature.* events back to the rest
	// of the platform. We tolerate misconfigured RabbitMQ for local dev but
	// log loudly because none of the downstream pipeline (toca-deal status
	// updates) will work without it.
	var rb *events.RabbitMQEventBus
	var eventBus events.EventBus
	if cfg.RabbitMQ.URI != "" {
		rb, err = events.NewRabbitMQEventBusPG(cfg.RabbitMQ.URI, pgDB)
		if err != nil {
			log.Printf("Failed to connect to RabbitMQ: %v. Falling back to InMemory bus.", err)
			eventBus = events.NewInMemoryEventBus()
		} else {
			log.Println("Connected to RabbitMQ")
			defer rb.Close()
			eventBus = rb
		}
	} else {
		log.Println("RabbitMQ URI not configured — using InMemory bus (events go nowhere outside this process)")
		eventBus = events.NewInMemoryEventBus()
	}

	// Wire dependencies for the signature pipeline.
	credsProvider := credential.NewEnvCredentialProvider()
	clicksignClient := clicksign.NewClient(credsProvider)
	dealClient := clients.NewDealClient()
	envelopeRepo := repository.NewEnvelopePostgresRepository(pgDB)

	// Pick the PDF rendering strategy from env. With GOTENBERG_URL set, HTML
	// contracts are rendered to PDF before being uploaded to Clicksign.
	// WithDB enables the atomic publish+commit path for both services:
	// webhook handlers (WebhookService) and the operator Reconcile path
	// (EnvelopeService) now write the envelope row and the matching
	// outbox events in a single Postgres transaction. See audit P0.1
	// follow-up + signature/internal/service/{webhook,envelope}_service.go.
	envelopeService := service.NewEnvelopeService(envelopeRepo, clicksignClient, credsProvider, dealClient, pdf.NewFromEnv(), eventBus).WithDB(pgDB)
	webhookService := service.NewWebhookService(envelopeRepo, eventBus).WithDB(pgDB).WithClicksign(clicksignClient)

	// Subscribe to signature.requested. Only do this if RabbitMQ is up —
	// the InMemory bus would never deliver these because the publisher
	// (toca-deal) is in a different process.
	if rb != nil {
		dealSub := service.NewDealSubscriber(envelopeService)
		if err := rb.SubscribeWithQueue("toca-signature.signature.requested", "signature.requested", dealSub); err != nil {
			log.Printf("Failed to subscribe to signature.requested: %v", err)
		}
		rb.StartDLQConsumers()
	}

	// Rede de segurança: webhook pode atrasar ou se perder, e sem isso o
	// envelope fica preso em RUNNING do nosso lado mesmo já finalizado no
	// provedor — deixando o contrato em PENDING_SIGNATURE sem ninguém perceber.
	sweeperCtx, stopSweeper := context.WithCancel(context.Background())
	defer stopSweeper()
	sweeper := service.NewReconcileSweeper(envelopeService, envelopeRepo, 0)
	go sweeper.Start(sweeperCtx)

	r := routes.SetupRouter(cfg, pgDB, routes.Deps{
		Repo:            envelopeRepo,
		Creds:           credsProvider,
		WebhookService:  webhookService,
		EnvelopeService: envelopeService,
	})
	r.Use(pkgmw.RequestID())
	r.Use(tracing.Middleware("toca-signature"))
	r.Use(pkgmw.RequestTimeout(0))

	readiness := health.NewReadinessChecker(health.NewPostgresChecker(pgDB.DB.DB))
	if rb != nil {
		readiness.Add(health.NewDynamicRabbitMQChecker(rb))
	}
	health.RegisterGin(r, "toca-signature", readiness)
	deep := health.NewReadinessChecker(health.NewPostgresDeepChecker(pgDB.DB.DB))
	if rb != nil {
		deep.Add(health.NewDynamicRabbitMQChecker(rb))
	}
	health.RegisterDeepGin(r, "toca-signature", deep)

	srv := &http.Server{
		Addr:    ":" + cfg.Port,
		Handler: r,
	}

	// Surface the public webhook URL so the operator knows what to paste
	// into the Clicksign dashboard. Derived from PUBLIC_GATEWAY_URL (or the
	// WEBHOOK_PUBLIC_URL override). Empty means PUBLIC_GATEWAY_URL is unset
	// — webhook delivery from Clicksign won't reach us.
	if url := clicksign.PublicWebhookURL(); url != "" {
		log.Printf("Clicksign webhook URL (register this in your Clicksign dashboard): %s", url)
	} else {
		log.Println("WARNING: PUBLIC_GATEWAY_URL is not set — Clicksign won't be able to reach the webhook. Set it in .env (e.g. https://abc.ngrok-free.app for local dev) and restart.")
	}

	go func() {
		log.Printf("Starting Signature service on port %s", cfg.Port)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("listen: %s\n", err)
		}
	}()

	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit
	log.Println("Shutting down server...")
	// Encerra a varredura antes do servidor para ela não falar com o provedor
	// durante o desligamento.
	stopSweeper()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := srv.Shutdown(ctx); err != nil {
		log.Fatal("Server forced to shutdown:", err)
	}

	log.Println("Server exiting")
}
