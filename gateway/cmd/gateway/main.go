package main

import (
	"context"
	"log"
	"time"

	"github.com/gin-gonic/gin"
	gwconfig "github.com/oginoino/toca/gateway/internal/config"
	"github.com/oginoino/toca/gateway/internal/handlers"
	gwmiddleware "github.com/oginoino/toca/gateway/internal/middleware"
	"github.com/oginoino/toca/gateway/internal/repositories"
	"github.com/oginoino/toca/gateway/internal/services/proxy"
	pkgconfig "github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/health"
	"github.com/oginoino/toca/pkg/metrics"
	pkgmw "github.com/oginoino/toca/pkg/middleware"
	"github.com/oginoino/toca/pkg/tracing"
	"github.com/redis/go-redis/v9"
)

var rdb *redis.Client

func main() {
	cfg := gwconfig.Load()

	shutdown, err := tracing.InitProvider("gateway")
	if err == nil {
		defer func() { _ = shutdown(context.Background()) }()
	} else {
		log.Printf("Failed to initialize OpenTelemetry: %v", err)
	}

	r := gin.Default()
	r.Use(pkgmw.RequestID())
	r.Use(tracing.Middleware("gateway"))
	r.Use(metrics.GinMiddleware("gateway"))
	r.Use(pkgmw.RequestTimeoutWithSkip(60*time.Second, func(c *gin.Context) bool {
		switch c.Request.URL.Path {
		case "/api/v1/ai/chat", "/api/v1/ws":
			return true
		default:
			return false
		}
	}))
	r.RedirectTrailingSlash = false
	readiness := health.NewReadinessChecker()
	if rdb != nil {
		readiness.Add(health.NewRedisChecker(rdb))
	}
	health.RegisterGin(r, "gateway", readiness)
	deep := health.NewReadinessChecker()
	if rdb != nil {
		deep.Add(health.NewRedisDeepChecker(rdb, "health:probe:gateway"))
	}
	health.RegisterDeepGin(r, "gateway", deep)

	origins, err := gwmiddleware.AllowedCORSOrigins(cfg.AppEnv, cfg.AppMode, cfg.CORSAllowedOrigins, cfg.FrontendCORSURL)
	if err != nil {
		log.Fatalf("%s", err.Error())
	}

	r.Use(pkgmw.SetupCORS(pkgconfig.CORSConfig{
		AllowedOrigins:   origins,
		AllowedHeaders:   []string{"Origin", "Content-Length", "Content-Type", "Authorization", "X-Auth-Version", "X-Tenant-Id", "X-Idempotency-Key", "X-Request-ID"},
		AllowedMethods:   []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowCredentials: true,
	}))

	r.Use(pkgmw.SecurityHeaders())

	rdb = repositories.NewRedisClient(cfg.RedisURI)
	r.Use(gwmiddleware.RedisCache(rdb))
	rateLimiter := gwmiddleware.NewIPRateLimiter()
	r.Use(rateLimiter.Middleware())

	pxy := proxy.New()

	handlers.RegisterClientErrors(r)
	handlers.RegisterInfra(r)
	handlers.RegisterFrontend(r, cfg, pxy)
	handlers.RegisterAuth(r, cfg, pxy)
	handlers.RegisterFinancial(r, cfg, pxy)
	handlers.RegisterCRM(r, cfg, pxy)
	handlers.RegisterDeal(r, cfg, pxy)
	handlers.RegisterComm(r, cfg, pxy)
	handlers.RegisterOps(r, cfg, pxy)
	handlers.RegisterCalendar(r, cfg, pxy)
	handlers.RegisterPortal(r, cfg, pxy)
	handlers.RegisterAI(r, cfg, pxy)
	handlers.RegisterSignature(r, cfg, pxy)
	handlers.RegisterCore(r, cfg, pxy)

	log.Printf("Gateway running on port %s", cfg.Port)
	log.Printf("Auth Service: %s", cfg.AuthServiceURL)
	log.Printf("Core Service: %s", cfg.CoreServiceURL)
	log.Printf("Financial Service: %s", cfg.FinancialServiceURL)
	log.Printf("CRM Service: %s", cfg.CRMServiceURL)
	log.Printf("Deal Service: %s", cfg.DealServiceURL)
	log.Printf("Comm Service: %s", cfg.CommServiceURL)
	log.Printf("Ops Service: %s", cfg.OpsServiceURL)
	log.Printf("Calendar Service: %s", cfg.CalendarServiceURL)
	log.Printf("Portal Service: %s", cfg.PortalServiceURL)
	log.Printf("AI Service: %s", cfg.AIServiceURL)
	log.Printf("Signature Service: %s", cfg.SignatureServiceURL)

	if err := r.Run(":" + cfg.Port); err != nil {
		panic(err)
	}
}
