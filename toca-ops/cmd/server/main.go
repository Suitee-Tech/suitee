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
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-ops/internal/api/routes"
	"github.com/oginoino/toca/toca-ops/internal/repository/mongodb"
	"github.com/oginoino/toca/toca-ops/internal/service"
	"go.mongodb.org/mongo-driver/v2/bson"
)

func main() {

	// Initialize OpenTelemetry
	shutdown, err := tracing.InitProvider("toca-ops")
	if err == nil {
		defer shutdown(context.Background())
	} else {
		log.Printf("Failed to initialize OpenTelemetry: %v", err)
	}
	// Load configuration
	cfg := config.LoadBaseConfig()

	// Connect to Database
	db, err := database.NewMongoDB(cfg.Database.URI, cfg.Database.Name, cfg.Database.MaxPoolSize, cfg.Database.MinPoolSize)
	if err != nil {
		log.Fatalf("Failed to connect to database: %v", err)
	}
	defer db.Close(context.Background())

	// Ensure MongoDB indexes
	if err := database.EnsureIndexes(db.DB, []database.IndexDef{
		{Collection: "inspections", Keys: bson.D{{Key: "tenant_id", Value: 1}}},
		{Collection: "inspections", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "property_id", Value: 1}}},
		{Collection: "inspections", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "status", Value: 1}}},
		{Collection: "keys", Keys: bson.D{{Key: "tenant_id", Value: 1}}},
		{Collection: "keys", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "property_id", Value: 1}}},
		{Collection: "maintenance_tickets", Keys: bson.D{{Key: "tenant_id", Value: 1}}},
		{Collection: "maintenance_tickets", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "status", Value: 1}}},
		{Collection: "tickets", Keys: bson.D{{Key: "tenant_id", Value: 1}}},
		{Collection: "tickets", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "status", Value: 1}}},
		{Collection: "tickets", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "requester_account_id", Value: 1}}},
	}); err != nil {
		log.Printf("Warning: Failed to ensure indexes: %v", err)
	}

	// Repositories
	maintenanceRepo := mongodb.NewMaintenanceRepository(db.DB)
	keyRepo := mongodb.NewKeyRepository(db.DB)
	inspectionRepo := mongodb.NewInspectionRepository(db.DB)
	ticketRepo := mongodb.NewTicketRepository(db.DB)

	// Optional EventBus
	var eventBus events.EventBus
	if cfg.RabbitMQ.URI != "" {
		rb, err := events.NewRabbitMQEventBus(cfg.RabbitMQ.URI, db.DB)
		if err != nil {
			log.Printf("Failed to connect to RabbitMQ: %v", err)
		} else {
			defer rb.Close()
			eventBus = rb
			log.Println("Connected to RabbitMQ")
		}
	}

	// Services
	maintenanceService := service.NewMaintenanceService(maintenanceRepo, eventBus)
	keyService := service.NewKeyService(keyRepo)
	inspectionService := service.NewInspectionService(inspectionRepo)
	ticketService := service.NewTicketService(ticketRepo, eventBus)

	// Setup Router
	r := routes.SetupRouter(cfg, maintenanceService, keyService, inspectionService, ticketService)
	r.Use(tracing.Middleware("toca-ops"))

	// Start Server
	srv := &http.Server{
		Addr:    ":" + cfg.Port,
		Handler: r,
	}

	go func() {
		log.Printf("Starting Ops service on port %s", cfg.Port)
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
