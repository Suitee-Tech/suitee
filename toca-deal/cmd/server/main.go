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
	"github.com/oginoino/toca/pkg/health"
	"github.com/oginoino/toca/pkg/storage"
	"github.com/oginoino/toca/toca-deal/internal/api/v1/routes"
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
		log.Fatalf("Failed to connect to Postgres: %v", err)
	}
	defer pgDB.Close()
	log.Printf("Connected to Postgres database: %s", cfg.Database.Name)

	// Setup EventBus
	var eventBus events.EventBus
	var rb *events.RabbitMQEventBus
	if cfg.RabbitMQ.URI != "" {
		rb, err = events.NewRabbitMQEventBusPG(cfg.RabbitMQ.URI, pgDB)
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
	r := routes.SetupRouter(cfg, pgDB, eventBus, storageService)
	r.Use(tracing.Middleware("toca-deal"))

	readiness := health.NewReadinessChecker(health.NewPostgresChecker(pgDB.DB.DB))
	if rb != nil {
		readiness.Add(health.NewRabbitMQChecker(rb.Channel()))
	}
	health.RegisterGin(r, "toca-deal", readiness)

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
