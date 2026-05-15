package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/tracing"

	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/health"
	"github.com/oginoino/toca/pkg/storage"
	"github.com/oginoino/toca/toca-deal/internal/api/v1/routes"
	"github.com/oginoino/toca/toca-deal/internal/service"
)

// reconciliationInterval reads RECONCILIATION_INTERVAL_MINUTES from env and
// falls back to 6h. Returns 0 when the env value is "0" so operators can
// disable the loop entirely (useful in CI / tests).
func reconciliationInterval() time.Duration {
	raw := os.Getenv("RECONCILIATION_INTERVAL_MINUTES")
	if raw == "" {
		return 6 * time.Hour
	}
	n, err := strconv.Atoi(raw)
	if err != nil || n < 0 {
		return 6 * time.Hour
	}
	if n == 0 {
		return 0
	}
	return time.Duration(n) * time.Minute
}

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
		defer func() { _ = shutdown(context.Background()) }()
	} else {
		log.Printf("Failed to initialize OpenTelemetry: %v", err)
	}
	// Load configuration
	cfg := config.LoadBaseConfig()

	pgDB, err := database.ConnectPostgres(context.Background(), cfg.Database)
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
	r, services := routes.SetupRouter(cfg, pgDB, eventBus, storageService)
	r.Use(tracing.Middleware("toca-deal"))
	// Hard ceiling on per-request processing time. Defends against the
	// downstream "everything hangs at 20s" symptom — if a single handler
	// (or a transitive DB query / external client) stalls past this
	// deadline, the context cancels, the in-flight query is aborted and
	// the request returns 504. Far better than the previous behavior
	// where a stuck goroutine kept holding its conn while the operator
	// stared at a spinner. Keep it ABOVE the axios client timeout (20s)
	// so the client always sees the explicit error.
	r.Use(requestTimeoutMiddleware(18 * time.Second))

	// Subscribe to signature events from toca-signature so the contract is
	// updated as signers complete (or refuse) the Clicksign flow. The
	// envelope_finished handler is what re-emits the existing
	// ContractSignedEvent that toca-financial consumes to create the Rental
	// aggregate — keeping the downstream pipeline ignorant of who signed.
	if rb != nil {
		signerSignedHandler := service.NewSignerSignedHandler(services.Contract)
		if err := rb.SubscribeWithQueue("toca-deal.signature.signer_signed", "signature.signer_signed", signerSignedHandler); err != nil {
			log.Printf("Failed to subscribe to signature.signer_signed: %v", err)
		} else {
			log.Println("Subscribed to signature.signer_signed")
		}

		envelopeFinishedHandler := service.NewEnvelopeFinishedHandler(services.Contract)
		if err := rb.SubscribeWithQueue("toca-deal.signature.envelope_finished", "signature.envelope_finished", envelopeFinishedHandler); err != nil {
			log.Printf("Failed to subscribe to signature.envelope_finished: %v", err)
		} else {
			log.Println("Subscribed to signature.envelope_finished")
		}

		// Second consumer on signature.envelope_finished — dedicated to
		// downloading the signed PDF from Clicksign and persisting it in
		// MinIO via DocumentService. Lives on its own queue so a transient
		// storage outage retries independently from the contract status flip.
		if services.Document != nil {
			persistSignedPDF := service.NewSignedPDFPersistHandler(services.Document)
			if err := rb.SubscribeWithQueue("toca-deal.signature.envelope_finished.persist_signed_pdf", "signature.envelope_finished", persistSignedPDF); err != nil {
				log.Printf("Failed to subscribe to signature.envelope_finished[persist_signed_pdf]: %v", err)
			} else {
				log.Println("Subscribed to signature.envelope_finished[persist_signed_pdf]")
			}
		}

		refusedHandler := service.NewSignatureRefusedHandler(services.Contract)
		if err := rb.SubscribeWithQueue("toca-deal.signature.refused", "signature.refused", refusedHandler); err != nil {
			log.Printf("Failed to subscribe to signature.refused: %v", err)
		} else {
			log.Println("Subscribed to signature.refused")
		}

		expiredHandler := service.NewSignatureExpiredHandler(services.Contract)
		if err := rb.SubscribeWithQueue("toca-deal.signature.expired", "signature.expired", expiredHandler); err != nil {
			log.Printf("Failed to subscribe to signature.expired: %v", err)
		} else {
			log.Println("Subscribed to signature.expired")
		}

		envelopeStartedHandler := service.NewEnvelopeStartedHandler(services.Contract)
		if err := rb.SubscribeWithQueue("toca-deal.signature.envelope_started", "signature.envelope_started", envelopeStartedHandler); err != nil {
			log.Printf("Failed to subscribe to signature.envelope_started: %v", err)
		} else {
			log.Println("Subscribed to signature.envelope_started")
		}

		signerViewedHandler := service.NewSignerViewedHandler(services.Contract)
		if err := rb.SubscribeWithQueue("toca-deal.signature.signer_viewed", "signature.signer_viewed", signerViewedHandler); err != nil {
			log.Printf("Failed to subscribe to signature.signer_viewed: %v", err)
		} else {
			log.Println("Subscribed to signature.signer_viewed")
		}

		// Projection refresh subscribers — keep denormalized snapshots in
		// toca-deal in sync with the canonical source services. See
		// docs/architecture/data-consistency-audit.md §8.6 + §8.13. The
		// publishers themselves live in toca-core and toca-crm (Onda 2-3).
		if services.ContractRepo != nil {
			propertyUpdated := service.NewPropertyUpdatedHandler(services.ContractRepo)
			if err := rb.SubscribeWithQueue("toca-deal.property.updated.refresh_title", "property.updated", propertyUpdated); err != nil {
				log.Printf("Failed to subscribe to property.updated: %v", err)
			} else {
				log.Println("Subscribed to property.updated (refresh contract title)")
			}
		}

		if services.DealRepo != nil {
			leadUpdated := service.NewLeadUpdatedHandler(services.DealRepo)
			if err := rb.SubscribeWithQueue("toca-deal.lead.updated.refresh_parties", "lead.updated", leadUpdated); err != nil {
				log.Printf("Failed to subscribe to lead.updated: %v", err)
			} else {
				log.Println("Subscribed to lead.updated (refresh party labels)")
			}
		}

		rb.StartDLQConsumers()
	}

	// Proactive reconciliation loop — sweeps SIGNED contracts older than 24h
	// (but < 30d) and re-applies the signer-projection auto-heal so that
	// deals which never transition status don't sit stale forever. See
	// docs/architecture/data-consistency-audit.md §8.10 and
	// toca-deal/internal/service/reconciliation_service.go.
	reconcileCtx, cancelReconcile := context.WithCancel(context.Background())
	defer cancelReconcile()
	if services.Contract != nil {
		reconciliationService := service.NewReconciliationService(pgDB, services.Contract)
		// Admin endpoint: POST /admin/deals/:id/reconcile-signers forces an
		// immediate sync regardless of the 24h age guard. Recovery hatch
		// for support — frontend operators can hit this when a freshly
		// drifted deal blocks the "Concluído" gate without waiting for
		// the periodic sweep. Requires X-Internal-Key.
		service.RegisterDealReconcileAdminRoutes(r, reconciliationService)
		interval := reconciliationInterval()
		if interval > 0 {
			reconciliationService.RunReconciliationLoop(reconcileCtx, interval, 24, 30)
			log.Printf("Reconciliation loop scheduled every %s", interval)
		} else {
			log.Printf("Reconciliation loop disabled (RECONCILIATION_INTERVAL_MINUTES=0)")
		}
	}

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

// requestTimeoutMiddleware wraps every request context with a hard deadline.
// When the deadline expires, the context cancels — downstream DB queries
// abort (database/sql honors ctx.Done()), HTTP clients abort, and the
// handler returns. The middleware then writes 504 if the handler didn't
// finish in time.
//
// Why this exists: without it, a single hung downstream (slow Clicksign
// PDF download, pg row lock, stuck RabbitMQ publish) keeps holding a pool
// connection and a goroutine forever — subsequent requests pile up behind
// it and the whole service appears to "freeze". A bounded deadline turns
// "infinite hang" into "fast failure", which is recoverable.
func requestTimeoutMiddleware(timeout time.Duration) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), timeout)
		defer cancel()
		c.Request = c.Request.WithContext(ctx)

		done := make(chan struct{})
		go func() {
			defer close(done)
			c.Next()
		}()

		select {
		case <-done:
			// Handler finished within budget — nothing to do.
		case <-ctx.Done():
			// Deadline hit before the handler returned. Cancel propagates
			// to the in-flight work; we surface 504 to the caller. If the
			// handler later tries to write to the ResponseWriter it'll
			// fail silently — gin's writer detects the abort.
			if !c.Writer.Written() {
				c.AbortWithStatusJSON(http.StatusGatewayTimeout, gin.H{
					"error":   "request timeout",
					"timeout": timeout.String(),
				})
			}
		}
	}
}
