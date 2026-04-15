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
	"github.com/oginoino/toca/pkg/storage"
	"github.com/oginoino/toca/toca-deal/internal/api/routes"
	"go.mongodb.org/mongo-driver/v2/bson"
)

// @title           Toca Deal API
// @version         1.0
// @description     Deal service for Toca ecosystem
// @termsOfService  http://swagger.io/terms/

// @contact.name   API Support
// @contact.url    http://www.swagger.io/support
// @contact.email  support@swagger.io

// @license.name  Apache 2.0
// @license.url   http://www.apache.org/licenses/LICENSE-2.0.html

// @host      localhost:8084
// @BasePath  /api/v1

// @securityDefinitions.apikey BearerAuth
// @in header
// @name Authorization

func main() {

	// Initialize OpenTelemetry
	shutdown, err := tracing.InitProvider("toca-deal")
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
		{Collection: "deals", Keys: bson.D{{Key: "tenant_id", Value: 1}}},
		{Collection: "deals", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "status", Value: 1}}},
		{Collection: "deals", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "updated_at", Value: -1}}},
		{Collection: "contracts", Keys: bson.D{{Key: "tenant_id", Value: 1}}},
		{Collection: "contracts", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "deal_id", Value: 1}}},
		{Collection: "contracts", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "status", Value: 1}}},
		{Collection: "documents", Keys: bson.D{{Key: "tenant_id", Value: 1}}},
		{Collection: "documents", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "contract_id", Value: 1}}},
		{Collection: "documents", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "entity_id", Value: 1}, {Key: "entity_type", Value: 1}}},
		{Collection: "documents", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "category", Value: 1}}},
		{Collection: "contract_templates", Keys: bson.D{{Key: "tenant_id", Value: 1}}},
	}); err != nil {
		log.Printf("Warning: Failed to ensure indexes: %v", err)
	}

	// Setup EventBus
	var eventBus events.EventBus
	if cfg.RabbitMQ.URI != "" {
		rb, err := events.NewRabbitMQEventBus(cfg.RabbitMQ.URI, db.DB)
		if err != nil {
			log.Printf("Failed to connect to RabbitMQ: %v. Using InMemory fallback.", err)
			eventBus = events.NewInMemoryEventBus()
		} else {
			log.Println("Connected to RabbitMQ")
			defer rb.Close()
			eventBus = rb
		}
	} else {
		log.Println("RabbitMQ URI not configured. Using InMemory EventBus.")
		eventBus = events.NewInMemoryEventBus()
	}

	// Setup Storage (local for dev, can swap with S3/GCS in production)
	storageService, err := storage.NewFromEnv()
	if err != nil {
		log.Printf("Warning: Failed to initialize storage: %v. File uploads will be unavailable.", err)
	}

	// Setup Router
	r := routes.SetupRouter(cfg, db, eventBus, storageService)
	r.Use(tracing.Middleware("toca-deal"))

	// Start Server
	srv := &http.Server{
		Addr:    ":" + cfg.Port,
		Handler: r,
	}

	go func() {
		log.Printf("Starting Deal service on port %s", cfg.Port)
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
