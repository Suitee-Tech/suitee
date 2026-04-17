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
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/toca-financial/internal/api/routes"
	"github.com/oginoino/toca/toca-financial/internal/repository/mongodb"
	"github.com/oginoino/toca/toca-financial/internal/service"
	"go.mongodb.org/mongo-driver/v2/bson"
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

	// Connect to Database
	db, err := database.NewMongoDB(cfg.Database.URI, cfg.Database.Name, cfg.Database.MaxPoolSize, cfg.Database.MinPoolSize)
	if err != nil {
		logger.Error("Failed to connect to database", "error", err)
		os.Exit(1)
	}
	logger.Info("Connected to Database")
	defer db.Close(context.Background())

	// Ensure MongoDB indexes
	if err := database.EnsureIndexes(db.DB, []database.IndexDef{
		{Collection: "charges", Keys: bson.D{{Key: "tenant_id", Value: 1}}},
		{Collection: "charges", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "contract_id", Value: 1}}},
		{Collection: "charges", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "status", Value: 1}}},
		{Collection: "charges", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "due_date", Value: 1}}},
		{Collection: "commissions", Keys: bson.D{{Key: "tenant_id", Value: 1}}},
		{Collection: "commissions", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "status", Value: 1}}},
		{Collection: "invoices", Keys: bson.D{{Key: "tenant_id", Value: 1}}},
		{Collection: "invoices", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "status", Value: 1}}},
		{Collection: "transactions", Keys: bson.D{{Key: "tenant_id", Value: 1}}},
		{Collection: "transactions", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "contract_id", Value: 1}}},
		{Collection: "owner_transfers", Keys: bson.D{{Key: "tenant_id", Value: 1}}},
		{Collection: "owner_transfers", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "contract_id", Value: 1}}},
		{Collection: "owner_transfers", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "status", Value: 1}}},
		{Collection: "charges", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "status", Value: 1}, {Key: "due_date", Value: 1}}},
		{Collection: "payments", Keys: bson.D{{Key: "transaction_id", Value: 1}}},
		{Collection: "payments", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "transaction_id", Value: 1}}},
		{Collection: "collections", Keys: bson.D{{Key: "tenant_id", Value: 1}}},
		{Collection: "collections", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "charge_ids", Value: 1}}},
		{Collection: "collections", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "debtor_id", Value: 1}, {Key: "status", Value: 1}}},
		{Collection: "commissions", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "deal_id", Value: 1}}},
		{Collection: "owner_transfers", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "owner_id", Value: 1}}},
		{Collection: "rental_charge_configs", Keys: bson.D{{Key: "tenant_id", Value: 1}}},
		{Collection: "rental_charge_configs", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "contract_id", Value: 1}}},
		{Collection: "rental_charge_configs", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "property_id", Value: 1}}},
	}); err != nil {
		logger.Error("Failed to ensure MongoDB indexes", "error", err)
	}

	// Setup Services (needed for event handler)
	commRepo := mongodb.NewCommissionRepository(db.DB)
	commService := service.NewCommissionService(commRepo)

	paymentRepo := mongodb.NewPaymentRepository(db.DB)
	abacatePayClient := service.NewAbacatePayClient(os.Getenv("PAYMENT_GATEWAY_API_KEY"))
	paymentService := service.NewPaymentService(paymentRepo, abacatePayClient)

	chargeRepo := mongodb.NewChargeRepository(db.DB)
	rentalConfigRepo := mongodb.NewRentalChargeConfigRepository(db.DB)
	rentalConfigService := service.NewRentalChargeConfigService(db, rentalConfigRepo, chargeRepo, paymentService, clients.NewDealClient())

	chargeService := service.NewChargeService(chargeRepo, paymentService, rentalConfigRepo)

	transferRepo := mongodb.NewTransferRepository(db.DB)
	transferService := service.NewTransferService(transferRepo)

	txRepo := mongodb.NewTransactionRepository(db.DB)
	txService := service.NewTransactionService(txRepo)

	// RabbitMQ & Events
	var eventBus events.EventBus
	if cfg.RabbitMQ.URI != "" {
		rb, err := events.NewRabbitMQEventBus(cfg.RabbitMQ.URI, db.DB)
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

			contractSignedHandler := service.NewContractSignedEventHandler(db, chargeService, transferService, txService, rentalConfigService)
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
		}
	}

	collectionRepo := mongodb.NewCollectionRepository(db.DB)
	delinquencyService := service.NewDelinquencyService(chargeRepo, collectionRepo, eventBus, service.DefaultDelinquencyConfig())
	delinquencyService.Start()
	defer delinquencyService.Stop()

	// Setup Router
	r := routes.SetupRouter(cfg, db, eventBus, delinquencyService)
	r.Use(tracing.Middleware("toca-financial"))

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
