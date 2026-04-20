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
	"github.com/oginoino/toca/toca-ops/internal/api/v1/routes"
	"github.com/oginoino/toca/toca-ops/internal/repository"
	"github.com/oginoino/toca/toca-ops/internal/service"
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

	// Repositories
	maintenanceRepo := repository.NewMaintenancePostgresRepository(pgDB)
	keyRepo := repository.NewKeyPostgresRepository(pgDB)
	inspectionRepo := repository.NewInspectionPostgresRepository(pgDB)
	ticketRepo := repository.NewTicketPostgresRepository(pgDB)

	// Optional EventBus
	var eventBus events.EventBus
	var rb *events.RabbitMQEventBus
	if cfg.RabbitMQ.URI != "" {
		rb, err = events.NewRabbitMQEventBusPG(cfg.RabbitMQ.URI, pgDB)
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
	readiness := health.NewReadinessChecker(health.NewPostgresChecker(pgDB.DB.DB))
	if rb != nil {
		readiness.Add(health.NewRabbitMQChecker(rb.Channel()))
	}
	health.RegisterGin(r, "toca-ops", readiness)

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
