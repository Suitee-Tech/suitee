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

	"github.com/oginoino/toca-core/internal/api/v1/routes"
	"github.com/oginoino/toca-core/internal/app"
	"github.com/oginoino/toca-core/internal/repository"
	"github.com/oginoino/toca-core/internal/service"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/health"
	"github.com/oginoino/toca/pkg/storage"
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

	// ----------------------------------------------------
	// SUPABASE: Conexão Definitiva com Postgres
	// ----------------------------------------------------
	supabaseDBURL := os.Getenv("SUPABASE_DB_URL")
	if supabaseDBURL == "" {
		logger.Error("SUPABASE_DB_URL is required", nil)
		os.Exit(1)
	}

	pgCfg := cfg.Database
	pgCfg.URI = supabaseDBURL
	pgDB, err := database.ConnectPostgres(context.Background(), pgCfg)
	if err != nil {
		logger.Error("Failed to connect to Postgres", map[string]interface{}{"error": err.Error()})
		os.Exit(1)
	}
	defer pgDB.Close()
	logger.Info("Connected to Postgres database", "name", cfg.Database.Name)

	storageService, err := storage.NewFromEnv()
	if err != nil {
		logger.Error("Failed to initialize storage", "error", err)
	}

	// Services
	logger.Info("Using Postgres Repository for Properties", nil)
	propertyRepo := repository.NewPropertyPostgresRepository(pgDB)
	propertyService := service.NewPropertyService(propertyRepo)

	partnershipRepo := repository.NewPartnershipPostgresRepository(pgDB)
	partnershipService := service.NewPartnershipService(partnershipRepo)

	companyRepo := repository.NewCompanySettingsPostgresRepository(pgDB)
	appearanceRepo := repository.NewAppearancePostgresRepository(pgDB)
	permissionsRepo := repository.NewPermissionsPostgresRepository(pgDB)
	notificationsRepo := repository.NewNotificationSettingsPostgresRepository(pgDB)
	webhookRepo := repository.NewWebhookPostgresRepository(pgDB)
	apiKeyRepo := repository.NewAPIKeyPostgresRepository(pgDB)
	
	settingsService := service.NewSettingsService(companyRepo, appearanceRepo, permissionsRepo, notificationsRepo, webhookRepo, apiKeyRepo, storageService)

	// RabbitMQ & Events
	var rb *events.RabbitMQEventBus
	if cfg.RabbitMQ.URI != "" {
		rb, err = events.NewRabbitMQEventBusPG(cfg.RabbitMQ.URI, pgDB)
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

			rb.StartDLQConsumers()
		}
	} else {
		logger.Warn("RabbitMQ URI not configured. Event subscription disabled.")
	}

	router := routes.SetupRouter(cfg, propertyService, partnershipService, settingsService, storageService)
	router.Use(tracing.Middleware("toca-core"))
	if rb != nil {
		events.RegisterDLQAdminRoutes(router, rb)
	}
	readiness := health.NewReadinessChecker(health.NewPostgresChecker(pgDB.DB.DB))
	if rb != nil {
		readiness.Add(health.NewRabbitMQChecker(rb.Channel()))
	}
	health.RegisterGin(router, "toca-core", readiness)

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
