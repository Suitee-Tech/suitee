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
	"github.com/oginoino/toca/toca-comm/internal/api/v1/handlers"
	"github.com/oginoino/toca/toca-comm/internal/api/v1/routes"
	"github.com/oginoino/toca/toca-comm/internal/repository"
	"github.com/oginoino/toca/toca-comm/internal/service"
)

// @title           Toca Comm API
// @version         1.0
// @description     Communication service for Toca ecosystem
// @termsOfService  http://swagger.io/terms/

// @contact.name   API Support
// @contact.url    http://www.swagger.io/support
// @contact.email  support@swagger.io

// @license.name  Apache 2.0
// @license.url   http://www.apache.org/licenses/LICENSE-2.0.html

// @host      localhost:8081
// @BasePath  /api/v1

// @securityDefinitions.apikey BearerAuth
// @in header
// @name Authorization

func main() {

	// Initialize OpenTelemetry
	shutdown, err := tracing.InitProvider("toca-comm")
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

	// Dependencies
	notifService := service.NewNotificationService()
	notifHandler := handlers.NewNotificationHandler(notifService)

	hub := service.NewHub()
	go hub.Run()

	wsHandler := handlers.NewWebSocketHandler(hub)

	// Setup Storage
	storageService, err := storage.NewFromEnv()
	if err != nil {
		log.Fatalf("Failed to initialize storage: %v", err)
	}

	inAppRepo := repository.NewInAppNotificationPostgresRepository(pgDB)
	inAppService := service.NewInAppNotificationService(inAppRepo, hub)
	inAppHandler := handlers.NewInAppNotificationHandler(inAppService)

	msgRepo := repository.NewMessagePostgresRepository(pgDB)
	msgService := service.NewMessageService(msgRepo, hub, storageService, inAppService)
	msgHandler := handlers.NewMessageHandler(msgService)

	// Event Bus Setup
	var rb *events.RabbitMQEventBus
	var eventBus events.EventBus
	if cfg.RabbitMQ.URI != "" {
		rb, err = events.NewRabbitMQEventBusPG(cfg.RabbitMQ.URI, pgDB)
		if err != nil {
			log.Printf("Warning: Failed to connect to RabbitMQ: %v", err)
		} else {
			defer rb.Close()
			eventBus = rb

			commEventHandler := service.NewCommEventHandler(msgService, inAppService)

			// Subscribe to domain events with durable named queues
			eventBus.SubscribeWithQueue("toca-comm.deal.created", "deal.created", commEventHandler.HandleDealCreated)
			eventBus.SubscribeWithQueue("toca-comm.lead.created", "lead.created", commEventHandler.HandleLeadCreated)
			eventBus.SubscribeWithQueue("toca-comm.lead.assigned", "lead.assigned", commEventHandler.HandleLeadAssigned)
			eventBus.SubscribeWithQueue("toca-comm.portal.lead_received", "portal.lead_received", commEventHandler.HandlePortalLeadReceived)

			// Auth Events
			emailService := service.NewEmailService(cfg.Email)
			authEventHandler := service.NewAuthEventHandler(emailService)
			eventBus.SubscribeWithQueue("toca-comm.auth.user.registered", "auth.user.registered", authEventHandler.HandleUserRegistered)
			eventBus.SubscribeWithQueue("toca-comm.auth.password_reset.requested", "auth.password_reset.requested", authEventHandler.HandlePasswordResetRequested)
			eventBus.SubscribeWithQueue("toca-comm.auth.invitation.created", "auth.invitation.created", authEventHandler.HandleInvitationCreated)
			eventBus.SubscribeWithQueue("toca-comm.auth.otp.requested", "auth.otp.requested", authEventHandler.HandleOTPRequested)
			eventBus.SubscribeWithQueue("toca-comm.auth.client.invited", "auth.client.invited", authEventHandler.HandleClientInvited)

			eventConsumer := service.NewEventConsumer(eventBus, msgService, inAppService)
			if err := eventConsumer.Start(context.Background()); err != nil {
				log.Printf("Failed to start event consumer: %v", err)
			}

			rb.StartDLQConsumers()
		}
	}

	// Setup Router
	r := routes.SetupRouter(cfg, msgHandler, notifHandler, inAppHandler, wsHandler)
	r.Use(tracing.Middleware("toca-comm"))
	if rb != nil {
		events.RegisterDLQAdminRoutes(r, rb)
	}
	readiness := health.NewReadinessChecker(health.NewPostgresChecker(pgDB.DB.DB))
	if rb != nil {
		readiness.Add(health.NewRabbitMQChecker(rb.Channel()))
	}
	health.RegisterGin(r, "toca-comm", readiness)
	
	storageDir := os.Getenv("STORAGE_DIR")
	if storageDir == "" {
		storageDir = "./uploads"
	}
	r.Static("/uploads", storageDir)

	// Start Server
	srv := &http.Server{
		Addr:    ":" + cfg.Port,
		Handler: r,
	}

	go func() {
		log.Printf("Starting Communication service on port %s", cfg.Port)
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
