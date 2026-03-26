package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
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
	// Load configuration
	cfg := config.LoadBaseConfig()

	// Connect to Database
	db, err := database.NewMongoDB(cfg.Database.URI, cfg.Database.Name)
	if err != nil {
		log.Fatalf("Failed to connect to database: %v", err)
	}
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
		{Collection: "payments", Keys: bson.D{{Key: "transaction_id", Value: 1}}},
		{Collection: "collections", Keys: bson.D{{Key: "tenant_id", Value: 1}}},
	}); err != nil {
		log.Printf("Warning: Failed to ensure indexes: %v", err)
	}

	// Setup Services (needed for event handler)
	commRepo := mongodb.NewCommissionRepository(db.DB)
	commService := service.NewCommissionService(commRepo)

	paymentRepo := mongodb.NewPaymentRepository(db.DB)
	abacatePayClient := service.NewAbacatePayClient(os.Getenv("PAYMENT_GATEWAY_API_KEY"))
	paymentService := service.NewPaymentService(paymentRepo, abacatePayClient)

	chargeRepo := mongodb.NewChargeRepository(db.DB)
	chargeService := service.NewChargeService(chargeRepo, paymentService)

	transferRepo := mongodb.NewTransferRepository(db.DB)
	transferService := service.NewTransferService(transferRepo)

	txRepo := mongodb.NewTransactionRepository(db.DB)
	txService := service.NewTransactionService(txRepo)

	// RabbitMQ & Events
	var eventBus events.EventBus
	if cfg.RabbitMQ.URI != "" {
		rb, err := events.NewRabbitMQEventBus(cfg.RabbitMQ.URI)
		if err != nil {
			log.Printf("Failed to connect to RabbitMQ: %v", err)
		} else {
			defer rb.Close()
			log.Println("Connected to RabbitMQ")
			eventBus = rb

			// Register Handlers
			dealHandler := service.NewDealEventHandler(commService)
			if err := rb.SubscribeWithQueue("toca-financial.deal.converted", "deal.converted", dealHandler); err != nil {
				log.Printf("Failed to subscribe to deal events: %v", err)
			} else {
				log.Println("Subscribed to deal.converted")
			}

			contractSignedHandler := service.NewContractSignedEventHandler(chargeService, transferService, txService)
			if err := rb.SubscribeWithQueue("toca-financial.contract.signed", "contract.signed", contractSignedHandler); err != nil {
				log.Printf("Failed to subscribe to contract.signed events: %v", err)
			} else {
				log.Println("Subscribed to contract.signed")
			}
		}
	}

	collectionRepo := mongodb.NewCollectionRepository(db.DB)
	delinquencyService := service.NewDelinquencyService(chargeRepo, collectionRepo, eventBus, service.DefaultDelinquencyConfig())
	delinquencyService.Start()
	defer delinquencyService.Stop()

	// Setup Router
	r := routes.SetupRouter(cfg, db, eventBus, delinquencyService)

	// Start Server
	srv := &http.Server{
		Addr:    ":" + cfg.Port,
		Handler: r,
	}

	go func() {
		log.Printf("Starting financial service on port %s", cfg.Port)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("listen: %s\n", err)
		}
	}()

	// Graceful Shutdown
	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit
	log.Println("Shutting down server...")

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := srv.Shutdown(ctx); err != nil {
		log.Fatal("Server forced to shutdown:", err)
	}

	log.Println("Server exiting")
}
