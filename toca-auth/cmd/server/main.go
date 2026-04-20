package main

import (
	"context"
	"github.com/oginoino/toca/pkg/tracing"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/oginoino/toca-auth/internal/api/v1/routes"
	"github.com/oginoino/toca-auth/internal/app"
	redisclient "github.com/oginoino/toca-auth/internal/infrastructure/redis"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/health"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/storage"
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

	// ----------------------------------------------------
	// SUPABASE: Conexão Definitiva com Postgres
	// ----------------------------------------------------
	supabaseDBURL := os.Getenv("SUPABASE_DB_URL")
	if supabaseDBURL == "" {
		log.Error("SUPABASE_DB_URL is required")
		os.Exit(1)
	}

	pgCfg := cfg.Database
	pgCfg.URI = supabaseDBURL
	pgDB, err := database.ConnectPostgres(context.Background(), pgCfg)
	if err != nil {
		log.Error("Failed to connect to Postgres", "error", err)
		os.Exit(1)
	}
	defer pgDB.Close()
	log.Info("Connected to Postgres database", "db", cfg.Database.Name)

	// Setup router
	storageService, err := storage.NewFromEnv()
	if err != nil {
		logger.Error("Failed to initialize storage", "error", err)
	}

	var bus events.EventBus
	rmqBus, err := events.NewRabbitMQEventBusPG(cfg.RabbitMQ.URI, pgDB)
	if err != nil {
		logger.Warn("Failed to connect to RabbitMQ", "error", err)
	} else {
		bus = rmqBus
		defer rmqBus.Close()
	}

	r := routes.SetupRouter(cfg, pgDB, storageService, bus)
	r.Use(tracing.Middleware("toca-auth"))
	readiness := health.NewReadinessChecker(health.NewPostgresChecker(pgDB.DB.DB))
	if rmqBus != nil {
		readiness.Add(health.NewRabbitMQChecker(rmqBus.Channel()))
	}
	if healthRedis, err := redisclient.New(cfg.Redis.URI); err == nil {
		readiness.Add(health.NewRedisChecker(healthRedis.Raw()))
	}
	health.RegisterGin(r, "toca-auth", readiness)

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
