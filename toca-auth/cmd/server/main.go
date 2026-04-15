package main

import (
	"github.com/oginoino/toca/pkg/tracing"
	"context"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/oginoino/toca-auth/internal/api/routes"
	"github.com/oginoino/toca-auth/internal/app"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/storage"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

// @title           Toca Auth API
// @version         1.0
// @description     Authentication service for Toca ecosystem
// @termsOfService  http://swagger.io/terms/

// @contact.name   API Support
// @contact.url    http://www.swagger.io/support
// @contact.email  support@swagger.io

// @license.name  Apache 2.0
// @license.url   http://www.apache.org/licenses/LICENSE-2.0.html

// @host      localhost:8080
// @BasePath  /api/v1

// @securityDefinitions.apikey BearerAuth
// @in header
// @name Authorization

func main() {
	// Load configuration
	cfg := app.LoadAppConfig()

// Initialize OpenTelemetry
shutdown, err := tracing.InitProvider("toca-auth")
if err == nil {
defer shutdown(context.Background())
} else {
logger.Error("Failed to initialize OpenTelemetry", "error", err)
}

	// Setup logger
	logger.Setup(cfg.Logger)
	log := logger.Get()

	log.Info("Starting application", "app", "toca-auth-service", "env", cfg.AppEnv)

	// Connect to database
	db, err := database.NewMongoDB(cfg.Database.URI, cfg.Database.Name, cfg.Database.MaxPoolSize, cfg.Database.MinPoolSize)
	if err != nil {
		log.Error("Failed to connect to database", "error", err)
		os.Exit(1)
	}
	defer func() {
		if err := db.Close(context.Background()); err != nil {
			log.Error("Failed to close database connection", "error", err)
		}
	}()

	// Ensure MongoDB indexes
	indexes := []struct {
		Collection string
		Keys       bson.D
		Unique     bool
	}{
		{Collection: "credentials", Keys: bson.D{{Key: "email", Value: 1}}, Unique: true},
		{Collection: "credentials", Keys: bson.D{{Key: "account_id", Value: 1}}},
		{Collection: "accounts", Keys: bson.D{{Key: "type", Value: 1}}},
		{Collection: "invitations", Keys: bson.D{{Key: "token", Value: 1}}, Unique: true},
		{Collection: "invitations", Keys: bson.D{{Key: "email", Value: 1}, {Key: "company_id", Value: 1}}},
		{Collection: "password_resets", Keys: bson.D{{Key: "token", Value: 1}}, Unique: true},
		{Collection: "user_preferences", Keys: bson.D{{Key: "account_id", Value: 1}}, Unique: true},
	}
	for _, idx := range indexes {
		model := mongo.IndexModel{Keys: idx.Keys}
		if idx.Unique {
			model.Options = options.Index().SetUnique(true)
		}
		if _, err := db.DB.Collection(idx.Collection).Indexes().CreateOne(context.Background(), model); err != nil {
			log.Warn("Failed to create index", "collection", idx.Collection, "error", err)
		}
	}

	// Setup router
	storageService, err := storage.NewFromEnv()
	if err != nil {
		logger.Error("Failed to initialize storage", "error", err)
	}

	var bus events.EventBus
	rmqBus, err := events.NewRabbitMQEventBus(cfg.RabbitMQ.URI, db.DB)
	if err != nil {
		logger.Warn("Failed to connect to RabbitMQ", "error", err)
	} else {
		bus = rmqBus
		defer rmqBus.Close()
	}

	r := routes.SetupRouter(cfg, db, storageService, bus)
	r.Use(tracing.Middleware("toca-auth"))

	// Create server
	srv := &http.Server{
		Addr:    ":" + cfg.Port,
		Handler: r,
	}

	// Start server in a goroutine
	go func() {
		log.Info("Server starting", "port", cfg.Port)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Error("Failed to start server", "error", err)
			os.Exit(1)
		}
	}()

	// Graceful shutdown
	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit
	log.Info("Shutting down server...")

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	if err := srv.Shutdown(ctx); err != nil {
		log.Error("Server forced to shutdown", "error", err)
		os.Exit(1)
	}

	log.Info("Server exiting")
}
