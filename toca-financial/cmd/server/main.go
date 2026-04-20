package main

import (
	"github.com/oginoino/toca/pkg/tracing"
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/health"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/toca-financial/internal/api/v1/routes"
	"github.com/oginoino/toca/toca-financial/internal/repository"
	"github.com/oginoino/toca/toca-financial/internal/service"
)

// @title           Toca Financial API
// @version         1.0
// @description     Financial service for Toca ecosystem
// @termsOfService  http://swagger.io/terms/

// @contact.name   API Support
// @contact.url    http://www.swagger.io/support
// @contact.email  support@swagger.io

// @license.name  Apache 2.0
// @license.url   http://www.apache.org/licenses/LICENSE-2.0.html

// @host      localhost:8085
// @BasePath  /api/v1

// @securityDefinitions.apikey BearerAuth
// @in header
// @name Authorization

func main() {

	// Initialize OpenTelemetry
	shutdown, err := tracing.InitProvider("toca-financial")
	if err == nil {
		defer shutdown(context.Background())
	} else {
		log.Printf("Failed to initialize OpenTelemetry: %v", err)
	}
	// Load configuration
	cfg := config.LoadBaseConfig()

	// Setup Logger
	logger.Setup(logger.Config{
		Level:  "info",
		Format: "json",
	})
	logger.Info("Starting financial service", "port", cfg.Port)

	// Context with cancellation
	_, cancel := context.WithCancel(context.Background())
	defer cancel()

	// ----------------------------------------------------
	// SUPABASE: Conexão Definitiva com Postgres
	// ----------------------------------------------------
	supabaseDBURL := os.Getenv("SUPABASE_DB_URL")
	if supabaseDBURL == "" {
		log.Fatal("SUPABASE_DB_URL is required")
	}

	pgCfg := cfg.Database
	pgCfg.URI = supabaseDBURL
	pgDB, err := database.ConnectPostgres(context.Background(), pgCfg)
	if err != nil {
		logger.Error("Failed to connect to Postgres", "error", err)
		os.Exit(1)
	}
	defer pgDB.Close()
	logger.Info("Connected to Postgres database", "name", cfg.Database.Name)

	// Setup Services (needed for event handler)
	commRepo := repository.NewCommissionPostgresRepository(pgDB)
	commService := service.NewCommissionService(commRepo)

	paymentRepo := repository.NewPaymentPostgresRepository(pgDB)
	abacatePayClient := service.NewAbacatePayClient(os.Getenv("PAYMENT_GATEWAY_API_KEY"))
	paymentService := service.NewPaymentService(paymentRepo, abacatePayClient)

	chargeRepo := repository.NewChargePostgresRepository(pgDB)
	rentalConfigRepo := repository.NewRentalChargeConfigPostgresRepository(pgDB)
	rentalConfigService := service.NewRentalChargeConfigService(nil, rentalConfigRepo, chargeRepo, paymentService, clients.NewDealClient())

	chargeService := service.NewChargeService(chargeRepo, paymentService, rentalConfigRepo)

	transferRepo := repository.NewTransferPostgresRepository(pgDB)
	transferService := service.NewTransferService(transferRepo)

	txRepo := repository.NewTransactionPostgresRepository(pgDB)
	txService := service.NewTransactionService(txRepo)

	// RabbitMQ & Events
	var eventBus events.EventBus
	var rb *events.RabbitMQEventBus
	if cfg.RabbitMQ.URI != "" {
		rb, err = events.NewRabbitMQEventBusPG(cfg.RabbitMQ.URI, pgDB)
		if err != nil {
			logger.Error("Failed to connect to RabbitMQ", "error", err)
		} else {
			defer rb.Close()
			logger.Info("Connected to RabbitMQ")
			eventBus = rb

			// Register Handlers
			dealHandler := service.NewDealEventHandler(commService)
			if err := rb.SubscribeWithQueue("toca-financial.deal.converted", "deal.converted", dealHandler); err != nil {
				logger.Error("Failed to subscribe to deal events", "error", err)
			} else {
				logger.Info("Subscribed to deal.converted")
			}

			contractSignedHandler := service.NewContractSignedEventHandler(nil, chargeService, transferService, txService, rentalConfigService)
			if err := rb.SubscribeWithQueue("toca-financial.contract.signed", "contract.signed", contractSignedHandler); err != nil {
				logger.Error("Failed to subscribe to contract.signed events", "error", err)
			} else {
				logger.Info("Subscribed to contract.signed")
			}

			invoicePaidHandler := service.NewInvoicePaidEventHandler(commService)
			if err := rb.SubscribeWithQueue("toca-financial.invoice.paid", "invoice.paid", invoicePaidHandler); err != nil {
				logger.Error("Failed to subscribe to invoice.paid events", "error", err)
			} else {
				logger.Info("Subscribed to invoice.paid")
			}

			rb.StartDLQConsumers()
		}
	}

	collectionRepo := repository.NewCollectionPostgresRepository(pgDB)
	delinquencyService := service.NewDelinquencyService(chargeRepo, collectionRepo, eventBus, service.DefaultDelinquencyConfig())
	delinquencyService.Start()
	defer delinquencyService.Stop()

	// Setup Router
	r := routes.SetupRouter(cfg, pgDB, eventBus, delinquencyService)
	r.Use(tracing.Middleware("toca-financial"))
	if rb != nil {
		events.RegisterDLQAdminRoutes(r, rb)
	}
	readiness := health.NewReadinessChecker(health.NewPostgresChecker(pgDB.DB.DB))
	if rb != nil {
		readiness.Add(health.NewRabbitMQChecker(rb.Channel()))
	}
	health.RegisterGin(r, "toca-financial", readiness)

	// Start Server
	srv := &http.Server{
		Addr:    ":" + cfg.Port,
		Handler: r,
	}

	go func() {
		logger.Info("Starting financial service", "port", cfg.Port)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			logger.Error("listen failed", "error", err)
		}
	}()

	// Graceful Shutdown
	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit
	logger.Info("Shutting down server...")

	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer shutdownCancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		logger.Error("Server forced to shutdown:", "error", err)
	}

	logger.Info("Server exiting")
}
