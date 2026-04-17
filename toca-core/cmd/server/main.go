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

	"github.com/oginoino/toca-core/internal/api/routes"
	"github.com/oginoino/toca-core/internal/app"
	"github.com/oginoino/toca-core/internal/repository"
	"github.com/oginoino/toca-core/internal/service"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/logger"
	sharedDB "github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/storage"
	"go.mongodb.org/mongo-driver/v2/bson"
)

// @title           Toca Core API
// @version         1.0
// @description     Core service for Toca ecosystem (Properties, etc)
// @termsOfService  http://swagger.io/terms/

// @contact.name   API Support
// @contact.url    http://www.swagger.io/support
// @contact.email  support@swagger.io

// @license.name  Apache 2.0
// @license.url   http://www.apache.org/licenses/LICENSE-2.0.html

// @host      localhost:8082
// @BasePath  /api/v1

// @securityDefinitions.apikey BearerAuth
// @in header
// @name Authorization

func main() {
	cfg := app.LoadAppConfig()

	// Initialize OpenTelemetry
	shutdown, err := tracing.InitProvider("toca-core")
	if err == nil {
		defer shutdown(context.Background())
	} else {
		log.Printf("Failed to initialize OpenTelemetry: %v", err)
	}

	logger.Setup(cfg.Logger)
	logger.Info("Starting application", "app", "toca-core-api", "env", cfg.AppEnv)

	db, err := database.NewMongoDB(cfg.Database.URI, cfg.Database.Name, cfg.Database.MaxPoolSize, cfg.Database.MinPoolSize)
	if err != nil {
		logger.Error("Failed to connect to database", "error", err)
		os.Exit(1)
	}
	defer func() {
		if err := db.Close(context.Background()); err != nil {
			logger.Error("Failed to close database connection", "error", err)
		}
	}()
	logger.Info("Connected to database", "name", cfg.Database.Name)

	// Ensure MongoDB indexes
	if err := sharedDB.EnsureIndexes(db.DB, []sharedDB.IndexDef{
		{Collection: "properties", Keys: bson.D{{Key: "tenant_id", Value: 1}}},
		{Collection: "properties", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "status", Value: 1}}},
		{Collection: "properties", Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "property_type", Value: 1}}},
		{Collection: "partnerships", Keys: bson.D{{Key: "requester_id", Value: 1}}},
		{Collection: "partnerships", Keys: bson.D{{Key: "target_id", Value: 1}}},
		{Collection: "partnerships", Keys: bson.D{{Key: "status", Value: 1}}},
		{Collection: "company_settings", Keys: bson.D{{Key: "tenant_id", Value: 1}}, Unique: true},
		{Collection: "appearance_settings", Keys: bson.D{{Key: "tenant_id", Value: 1}}, Unique: true},
		{Collection: "role_permissions", Keys: bson.D{{Key: "tenant_id", Value: 1}}, Unique: true},
		{Collection: "notification_settings", Keys: bson.D{{Key: "tenant_id", Value: 1}}, Unique: true},
		{Collection: "webhooks", Keys: bson.D{{Key: "tenant_id", Value: 1}}},
		{Collection: "api_keys", Keys: bson.D{{Key: "tenant_id", Value: 1}}},
	}); err != nil {
		logger.Warn("Failed to ensure indexes", "error", err)
	}

	storageService, err := storage.NewFromEnv()
	if err != nil {
		logger.Error("Failed to initialize storage", "error", err)
	}

	// Services
	propertyRepo := repository.NewPropertyRepository(db.DB)
	propertyService := service.NewPropertyService(propertyRepo)

	partnershipRepo := repository.NewPartnershipRepository(db.DB)
	partnershipService := service.NewPartnershipService(partnershipRepo)

	companyRepo := repository.NewCompanySettingsRepository(db.DB)
	appearanceRepo := repository.NewAppearanceRepository(db.DB)
	permissionsRepo := repository.NewPermissionsRepository(db.DB)
	notificationsRepo := repository.NewNotificationSettingsRepository(db.DB)
	webhookRepo := repository.NewWebhookRepository(db.DB)
	apiKeyRepo := repository.NewAPIKeyRepository(db.DB)
	settingsService := service.NewSettingsService(companyRepo, appearanceRepo, permissionsRepo, notificationsRepo, webhookRepo, apiKeyRepo, storageService)

	// RabbitMQ & Events
	if cfg.RabbitMQ.URI != "" {
		rb, err := events.NewRabbitMQEventBus(cfg.RabbitMQ.URI, db.DB)
		if err != nil {
			logger.Error("Failed to connect to RabbitMQ", "error", err)
		} else {
			defer rb.Close()
			logger.Info("Connected to RabbitMQ")

			// Register Handler
			dealHandler := service.NewDealEventHandler(propertyService)
			if err := rb.SubscribeWithQueue("toca-core.deal.status_changed", "deal.status_changed", dealHandler); err != nil {
				logger.Error("Failed to subscribe to deal events", "error", err)
			} else {
				logger.Info("Subscribed to deal.status_changed")
			}
		}
	} else {
		logger.Warn("RabbitMQ URI not configured. Event subscription disabled.")
	}

	router := routes.SetupRouter(cfg, propertyService, partnershipService, settingsService, storageService)
	router.Use(tracing.Middleware("toca-core"))

	srv := &http.Server{
		Addr:    ":" + cfg.Port,
		Handler: router,
	}

	go func() {
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			logger.Error("Failed to start server", "error", err)
			os.Exit(1)
		}
	}()

	logger.Info("Server started", "port", cfg.Port)

	quit := make(chan os.Signal, 1)

	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit
	logger.Info("Shutting down server...")

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := srv.Shutdown(ctx); err != nil {
		logger.Error("Server forced to shutdown", "error", err)
	}

	logger.Info("Server exiting")
}
