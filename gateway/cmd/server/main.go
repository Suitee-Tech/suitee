package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"log"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	pkgconfig "github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/health"
	"github.com/oginoino/toca/pkg/metrics"
	pkgmw "github.com/oginoino/toca/pkg/middleware"
	"github.com/oginoino/toca/pkg/tracing"
	"github.com/redis/go-redis/v9"
)

var rdb *redis.Client

func initRedis() {
	redisURI := os.Getenv("REDIS_URI")
	if redisURI == "" {
		redisURI = "redis://redis:6379"
	}
	opts, err := redis.ParseURL(redisURI)
	if err != nil {
		log.Printf("Failed to parse Redis URI: %v", err)
	} else {
		rdb = redis.NewClient(opts)
	}
}

type responseBodyWriter struct {
	gin.ResponseWriter
	body *bytes.Buffer
}

func (w responseBodyWriter) Write(b []byte) (int, error) {
	w.body.Write(b)
	return w.ResponseWriter.Write(b)
}

func buildDevCorsOrigins(frontendURL string) []string {
	out := make([]string, 0)
	seen := map[string]struct{}{}
	add := func(origin string) {
		origin = strings.TrimSpace(origin)
		if origin == "" {
			return
		}
		if _, ok := seen[origin]; ok {
			return
		}
		seen[origin] = struct{}{}
		out = append(out, origin)
	}

	add(frontendURL)
	add("http://localhost:5173")
	add("http://localhost:5174")
	add("http://127.0.0.1:5173")
	add("http://127.0.0.1:5174")

	if frontendURL != "" {
		if u, err := url.Parse(frontendURL); err == nil {
			scheme := u.Scheme
			if scheme == "" {
				scheme = "http"
			}
			host := u.Hostname()
			if host == "localhost" || host == "127.0.0.1" {
				add((&url.URL{Scheme: scheme, Host: host + ":5173"}).String())
				add((&url.URL{Scheme: scheme, Host: host + ":5174"}).String())
			}
		}
	}

	return out
}

func redisCacheMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		if rdb == nil || c.Request.Method != http.MethodGet {
			c.Next()
			return
		}

		if !strings.HasPrefix(c.Request.URL.Path, "/api/") {
			c.Next()
			return
		}

		if strings.HasPrefix(c.Request.URL.Path, "/api/v1/ai/") {
			c.Next()
			return
		}

		authHeader := c.GetHeader("Authorization")
		if authHeader == "" {
			authHeader = c.Query("token")
		}

		if strings.HasPrefix(c.Request.URL.Path, "/api/v1/auth") {
			c.Next()
			return
		}

		tenantHeader := c.GetHeader("X-Tenant-Id")
		rawKey := c.Request.URL.Path + "?" + c.Request.URL.RawQuery + "|" + tenantHeader + "|" + authHeader
		hash := sha256.Sum256([]byte(rawKey))
		cacheKey := "gateway:cache:" + hex.EncodeToString(hash[:])

		ctx := context.Background()
		cachedResp, err := rdb.Get(ctx, cacheKey).Result()
		if err == nil && cachedResp != "" {
			c.Header("X-Cache", "HIT")
			c.Header("Content-Type", "application/json")
			c.String(http.StatusOK, cachedResp)
			c.Abort()
			return
		}

		w := &responseBodyWriter{body: bytes.NewBufferString(""), ResponseWriter: c.Writer}
		c.Writer = w

		c.Next()

		if c.Writer.Status() == http.StatusOK {
			rdb.Set(ctx, cacheKey, w.body.String(), 10*time.Second)
		}
	}
}

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}

	frontendURL := os.Getenv("FRONTEND_URL")
	if frontendURL == "" {
		frontendURL = "http://localhost:5173"
	}
	frontendCORSURL := frontendURL
	frontendURL = strings.Replace(frontendURL, "localhost", "host.docker.internal", 1)
	frontendURL = strings.Replace(frontendURL, "127.0.0.1", "host.docker.internal", 1)

	authServiceURL := os.Getenv("AUTH_SERVICE_URL")
	if authServiceURL == "" {
		authServiceURL = "http://toca-auth:8081"
	}

	coreServiceURL := os.Getenv("CORE_SERVICE_URL")
	if coreServiceURL == "" {
		coreServiceURL = "http://toca-core:8082"
	}

	financialServiceURL := os.Getenv("FINANCIAL_SERVICE_URL")
	if financialServiceURL == "" {
		financialServiceURL = "http://toca-financial:8083"
	}

	crmServiceURL := os.Getenv("CRM_SERVICE_URL")
	if crmServiceURL == "" {
		crmServiceURL = "http://toca-crm:8084"
	}

	dealServiceURL := os.Getenv("DEAL_SERVICE_URL")
	if dealServiceURL == "" {
		dealServiceURL = "http://toca-deal:8085"
	}

	commServiceURL := os.Getenv("COMM_SERVICE_URL")
	if commServiceURL == "" {
		commServiceURL = "http://toca-comm:8086"
	}

	opsServiceURL := os.Getenv("OPS_SERVICE_URL")
	if opsServiceURL == "" {
		opsServiceURL = "http://toca-ops:8087"
	}

	calendarServiceURL := os.Getenv("CALENDAR_SERVICE_URL")
	if calendarServiceURL == "" {
		calendarServiceURL = "http://toca-calendar:8088"
	}

	portalServiceURL := os.Getenv("PORTAL_SERVICE_URL")
	if portalServiceURL == "" {
		portalServiceURL = "http://toca-portal:8089"
	}

	aiServiceURL := os.Getenv("AI_SERVICE_URL")
	if aiServiceURL == "" {
		aiServiceURL = "http://toca-ai:8092"
	}

	signatureServiceURL := os.Getenv("SIGNATURE_SERVICE_URL")
	if signatureServiceURL == "" {
		signatureServiceURL = "http://toca-signature:8093"
	}

	// Initialize OpenTelemetry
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
	// Gateway timeout is higher than service timeouts because some routes
	// fan out to multiple services (each capped at 30s).
	r.Use(pkgmw.RequestTimeout(60 * time.Second))
	r.RedirectTrailingSlash = false
	readiness := health.NewReadinessChecker()
	if rdb != nil {
		readiness.Add(health.NewRedisChecker(rdb))
	}
	health.RegisterGin(r, "gateway", readiness)
	// Deep probe: SET/GET round-trip on Redis to verify the gateway can
	// actually serve traffic, not just answer the TCP ping.
	deep := health.NewReadinessChecker()
	if rdb != nil {
		deep.Add(health.NewRedisDeepChecker(rdb, "health:probe:gateway"))
	}
	health.RegisterDeepGin(r, "gateway", deep)

	r.GET("/metrics", metrics.Handler())

	// CORS Configuration — restrict to configured origins. Release mode
	// enforces an explicit allowlist (no wildcard, no empty list); dev
	// falls back to localhost variants if no env override is set.
	appEnv := os.Getenv("APP_ENV")
	appMode := os.Getenv("APP_MODE")
	isRelease := strings.EqualFold(appMode, "release") || strings.EqualFold(appEnv, "production") || strings.EqualFold(appEnv, "prod")

	allowedOrigins := os.Getenv("CORS_ALLOWED_ORIGINS")
	if allowedOrigins == "" {
		allowedOrigins = os.Getenv("ALLOWED_ORIGINS")
	}

	parsedOrigins := make([]string, 0)
	for _, o := range strings.Split(allowedOrigins, ",") {
		o = strings.TrimSpace(o)
		if o != "" {
			parsedOrigins = append(parsedOrigins, o)
		}
	}

	var origins []string
	if isRelease {
		if len(parsedOrigins) == 0 {
			log.Fatalf("CORS origins must be configured via CORS_ALLOWED_ORIGINS/ALLOWED_ORIGINS in release mode")
		}
		for _, o := range parsedOrigins {
			if o == "*" {
				log.Fatalf("CORS wildcard origin is not allowed in release mode")
			}
		}
		origins = parsedOrigins
	} else if len(parsedOrigins) > 0 {
		origins = parsedOrigins
	} else {
		origins = buildDevCorsOrigins(frontendCORSURL)
	}

	r.Use(pkgmw.SetupCORS(pkgconfig.CORSConfig{
		AllowedOrigins:   origins,
		AllowedHeaders:   []string{"Origin", "Content-Length", "Content-Type", "Authorization", "X-Auth-Version", "X-Tenant-Id", "X-Idempotency-Key"},
		AllowedMethods:   []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowCredentials: true,
	}))

	// Security headers
	r.Use(pkgmw.SecurityHeaders())

	initRedis()
	// Use Redis cache BEFORE rate limiting. This way, cached responses are served immediately
	// without consuming the user's rate limit budget!
	r.Use(redisCacheMiddleware())

	// Rate limiting
	r.Use(rateLimitMiddleware())

	r.Any("/portal", reverseProxy(frontendURL))
	r.Any("/portal/*path", reverseProxy(frontendURL))
	r.Any("/assets/*path", reverseProxy(frontendURL))

	// Auth Service
	r.Any("/api/v1/auth", reverseProxy(authServiceURL))
	r.Any("/api/v1/auth/*path", reverseProxy(authServiceURL))
	r.Any("/api/v1/companies", reverseProxy(authServiceURL))
	r.Any("/api/v1/companies/*path", reverseProxy(authServiceURL))
	r.Any("/api/v1/settings", reverseProxy(authServiceURL))
	r.Any("/api/v1/settings/*path", reverseProxy(authServiceURL))
	// LGPD endpoints (#475 acesso, #476 esquecimento) — toca-auth owna.
	r.Any("/api/v1/lgpd", reverseProxy(authServiceURL))
	r.Any("/api/v1/lgpd/*path", reverseProxy(authServiceURL))
	// Audit trail global — toca-auth expõe (#470). Gate por
	// system:view_audit_trail acontece no serviço.
	r.Any("/api/v1/audit-trail", reverseProxy(authServiceURL))
	r.Any("/api/v1/audit-trail/*path", reverseProxy(authServiceURL))

	// Specialized Services (Specific Paths)
	r.Any("/api/v1/commissions", reverseProxy(financialServiceURL))
	r.Any("/api/v1/commissions/*path", reverseProxy(financialServiceURL))
	r.Any("/api/v1/invoices", reverseProxy(financialServiceURL))
	r.Any("/api/v1/invoices/*path", reverseProxy(financialServiceURL))
	r.Any("/api/v1/transactions", reverseProxy(financialServiceURL))
	r.Any("/api/v1/transactions/*path", reverseProxy(financialServiceURL))
	r.Any("/api/v1/charges", reverseProxy(financialServiceURL))
	r.Any("/api/v1/charges/*path", reverseProxy(financialServiceURL))
	r.Any("/api/v1/rental-charge-configs", reverseProxy(financialServiceURL))
	r.Any("/api/v1/rental-charge-configs/*path", reverseProxy(financialServiceURL))
	// Phase 4 admin rentals + Phase 5 portal rentals. Both live in
	// toca-financial. The /rental-charge-configs route above is unrelated
	// (cobrança recorrente config) — Rental aggregate is its own thing.
	r.Any("/api/v1/rentals", reverseProxy(financialServiceURL))
	r.Any("/api/v1/rentals/*path", reverseProxy(financialServiceURL))
	r.Any("/api/v1/transfers", reverseProxy(financialServiceURL))
	r.Any("/api/v1/transfers/*path", reverseProxy(financialServiceURL))
	r.Any("/api/v1/collections", reverseProxy(financialServiceURL))
	r.Any("/api/v1/collections/*path", reverseProxy(financialServiceURL))
	r.Any("/api/v1/delinquency", reverseProxy(financialServiceURL))
	r.Any("/api/v1/delinquency/*path", reverseProxy(financialServiceURL))
	r.Any("/api/v1/payments", reverseProxy(financialServiceURL))
	r.Any("/api/v1/payments/*path", reverseProxy(financialServiceURL))
	r.Any("/api/v1/webhooks", reverseProxy(financialServiceURL))
	r.Any("/api/v1/webhooks/*path", reverseProxy(financialServiceURL))
	r.Any("/api/v1/fiscal", reverseProxy(financialServiceURL))
	r.Any("/api/v1/fiscal/*path", reverseProxy(financialServiceURL))
	// Phase 6 — endpoints faltantes que existem em toca-financial mas o
	// gateway não encaminhava.
	r.Any("/api/v1/reminder-rules", reverseProxy(financialServiceURL))
	r.Any("/api/v1/reminder-rules/*path", reverseProxy(financialServiceURL))
	r.Any("/api/v1/sale-billing-plans", reverseProxy(financialServiceURL))
	r.Any("/api/v1/sale-billing-plans/*path", reverseProxy(financialServiceURL))
	r.Any("/api/v1/payout-orders", reverseProxy(financialServiceURL))
	r.Any("/api/v1/payout-orders/*path", reverseProxy(financialServiceURL))
	r.Any("/api/v1/utility-accounts", reverseProxy(financialServiceURL))
	r.Any("/api/v1/utility-accounts/*path", reverseProxy(financialServiceURL))
	r.Any("/api/v1/withdrawals", reverseProxy(financialServiceURL))
	r.Any("/api/v1/withdrawals/*path", reverseProxy(financialServiceURL))
	r.Any("/api/v1/reports", reverseProxy(financialServiceURL))
	r.Any("/api/v1/reports/*path", reverseProxy(financialServiceURL))
	r.Any("/api/v1/platform-subscription", reverseProxy(financialServiceURL))
	r.Any("/api/v1/platform-subscription/*path", reverseProxy(financialServiceURL))
	r.Any("/api/v1/financial-settings", reverseProxy(financialServiceURL))
	r.Any("/api/v1/financial-settings/*path", reverseProxy(financialServiceURL))
	r.Any("/api/v1/commission-rules", reverseProxy(financialServiceURL))
	r.Any("/api/v1/commission-rules/*path", reverseProxy(financialServiceURL))
	r.Any("/api/v1/proofs", reverseProxy(financialServiceURL))
	r.Any("/api/v1/owner-statements", reverseProxy(financialServiceURL))
	r.Any("/api/v1/owner-statements/*path", reverseProxy(financialServiceURL))

	r.Any("/api/v1/leads", reverseProxy(crmServiceURL))
	r.Any("/api/v1/leads/*path", reverseProxy(crmServiceURL))
	r.Any("/api/v1/brokers", reverseProxy(crmServiceURL))
	r.Any("/api/v1/brokers/*path", reverseProxy(crmServiceURL))
	r.Any("/api/v1/customers", reverseProxy(crmServiceURL))
	r.Any("/api/v1/customers/*path", reverseProxy(crmServiceURL))
	// Issue #474 — Async exports. toca-crm owna por enquanto (Leads).
	r.Any("/api/v1/exports", reverseProxy(crmServiceURL))
	r.Any("/api/v1/exports/*path", reverseProxy(crmServiceURL))

	r.Any("/api/v1/deals", reverseProxy(dealServiceURL))
	r.Any("/api/v1/deals/*path", reverseProxy(dealServiceURL))
	r.Any("/api/v1/contracts", reverseProxy(dealServiceURL))
	r.Any("/api/v1/contracts/*path", reverseProxy(dealServiceURL))
	r.Any("/api/v1/deal/internal", reverseProxy(dealServiceURL))
	r.Any("/api/v1/deal/internal/*path", reverseProxy(dealServiceURL))
	r.Any("/api/v1/contract-templates", reverseProxy(dealServiceURL))
	r.Any("/api/v1/contract-templates/*path", reverseProxy(dealServiceURL))
	r.Any("/api/v1/documents", reverseProxy(dealServiceURL))
	r.Any("/api/v1/documents/*path", reverseProxy(dealServiceURL))
	r.Any("/api/v1/portal", reverseProxy(dealServiceURL))
	r.Any("/api/v1/portal/*path", reverseProxy(dealServiceURL))

	// Phase 5.1 — /client-portal/* fan-out. Most endpoints live in toca-deal
	// (deals/charges/maintenance/tickets), but /rentals lives in
	// toca-financial. Gin doesn't allow `/client-portal/rentals` to
	// coexist with the wildcard `/client-portal/*path` at the same level
	// (panics on startup), so we use a single wildcard with a runtime
	// check to pick the upstream.
	clientPortalRouter := func(c *gin.Context) {
		// `path` here always starts with "/" — e.g. "/rentals", "/deals/123".
		// Phase 6 — financial portal endpoints: rentals + transfers + charges
		// + informes + owner-statements ficam em toca-financial. O restante
		// (deals, maintenance, tickets) segue em toca-deal.
		path := c.Param("path")
		switch {
		case strings.HasPrefix(path, "/rentals"),
			strings.HasPrefix(path, "/transfers"),
			strings.HasPrefix(path, "/charges"),
			strings.HasPrefix(path, "/informes"),
			strings.HasPrefix(path, "/owner-statements"):
			reverseProxy(financialServiceURL)(c)
			return
		}
		reverseProxy(dealServiceURL)(c)
	}
	r.Any("/api/v1/client-portal", reverseProxy(dealServiceURL))
	r.Any("/api/v1/client-portal/*path", clientPortalRouter)

	// Comm Service
	r.Any("/api/v1/messages", reverseProxy(commServiceURL))
	r.Any("/api/v1/messages/*path", reverseProxy(commServiceURL))
	r.Any("/api/v1/channels", reverseProxy(commServiceURL))
	r.Any("/api/v1/channels/*path", reverseProxy(commServiceURL))
	r.Any("/api/v1/templates", reverseProxy(commServiceURL))
	r.Any("/api/v1/templates/*path", reverseProxy(commServiceURL))
	r.Any("/api/v1/metrics", reverseProxy(commServiceURL))
	r.Any("/api/v1/metrics/*path", reverseProxy(commServiceURL))
	r.Any("/api/v1/notifications", reverseProxy(commServiceURL))
	r.Any("/api/v1/notifications/*path", reverseProxy(commServiceURL))
	r.Any("/api/v1/ws", reverseProxy(commServiceURL))
	r.Any("/uploads/*path", reverseProxy(commServiceURL))

	r.Any("/api/v1/maintenance", reverseProxy(opsServiceURL))
	r.Any("/api/v1/maintenance/*path", reverseProxy(opsServiceURL))
	r.Any("/api/v1/tickets", reverseProxy(opsServiceURL))
	r.Any("/api/v1/tickets/*path", reverseProxy(opsServiceURL))
	r.Any("/api/v1/keys", reverseProxy(opsServiceURL))
	r.Any("/api/v1/keys/*path", reverseProxy(opsServiceURL))
	r.Any("/api/v1/inspections", reverseProxy(opsServiceURL))
	r.Any("/api/v1/inspections/*path", reverseProxy(opsServiceURL))

	r.Any("/api/v1/appointments", reverseProxy(calendarServiceURL))
	r.Any("/api/v1/appointments/*path", reverseProxy(calendarServiceURL))

	// Portal Service - public feed + webhook routes and authenticated management
	r.Any("/api/v1/portals", reverseProxy(portalServiceURL))
	r.Any("/api/v1/portals/*path", reverseProxy(portalServiceURL))
	r.Any("/api/v1/integrations", reverseProxy(portalServiceURL))
	r.Any("/api/v1/integrations/*path", reverseProxy(portalServiceURL))
	r.Any("/api/v1/portal-stats", reverseProxy(portalServiceURL))
	r.Any("/api/v1/portal-stats/*path", reverseProxy(portalServiceURL))

	r.Any("/api/v1/ai/chat", streamingReverseProxy(aiServiceURL))
	r.Any("/api/v1/ai/conversations", reverseProxy(aiServiceURL))
	r.Any("/api/v1/ai/conversations/*path", reverseProxy(aiServiceURL))
	r.Any("/api/v1/ai/suggestions", reverseProxy(aiServiceURL))
	r.Any("/api/v1/ai/health", reverseProxy(aiServiceURL))
	r.Any("/api/v1/ai/tools", reverseProxy(aiServiceURL))

	// Signature service (Clicksign integration)
	r.Any("/api/v1/signature", reverseProxy(signatureServiceURL))
	r.Any("/api/v1/signature/*path", reverseProxy(signatureServiceURL))
	// Public webhook from Clicksign — no JWT, validated via HMAC + IP allowlist
	// inside toca-signature.
	r.Any("/webhooks/clicksign", reverseProxy(signatureServiceURL))

	// Core Service (Fallback for other APIs, excluding previously matched)
	// Gin doesn't support simple wildcard fallback like /api/*path if it conflicts with /api/v1/...
	// So we need to explicitly route Core Service paths or use NoRoute/NoMethod for fallback
	// OR we can route /api/v1/properties -> Core, /api/v1/health -> Core, etc.
	// But to keep it generic for Core, we can rely on specific routes for now OR use a workaround.
	// The conflict is because /api/*path overlaps with /api/v1/...

	// Workaround: Explicitly map Core known paths or use a catch-all that doesn't conflict?
	// Gin's router is a Radix tree, so /api/*path vs /api/v1/leads/*path is a conflict.
	// We can map /api/v1/*path to a handler that dispatches based on subpath, but reverseProxy is dumb.

	// Option 1: Map Core specific resources explicitly
	r.Any("/api/v1/properties", reverseProxy(coreServiceURL))
	r.Any("/api/v1/properties/*path", reverseProxy(coreServiceURL))
	// Phase 3.4 — captação aggregator. POST /api/v1/captacao creates the
	// Property + owners + capturing_brokers atomically and emits
	// `property.captured`. Same target as /properties since the handler
	// lives in toca-core. See toca-core/internal/api/v1/handlers/
	// captacao_handler.go.
	r.Any("/api/v1/captacao", reverseProxy(coreServiceURL))
	r.Any("/api/v1/captacao/*path", reverseProxy(coreServiceURL))
	r.Any("/api/v1/partnerships", reverseProxy(coreServiceURL))
	r.Any("/api/v1/partnerships/*path", reverseProxy(coreServiceURL))
	r.Any("/api/v1/company-settings", reverseProxy(coreServiceURL))
	r.Any("/api/v1/company-settings/*path", reverseProxy(coreServiceURL))
	r.Any("/api/v1/me/permissions", reverseProxy(coreServiceURL))
	r.Any("/api/v1/me/permissions/*path", reverseProxy(coreServiceURL))
	r.Any("/api/v1/health", reverseProxy(coreServiceURL))
	// Add other Core resources here if any

	// Option 2: Use NoRoute for fallback (risky if not careful)

	// Let's go with Option 1 for stability and clarity, assuming Core mainly handles properties and health.
	// If Core has more, we add them here.

	// Health check
	r.Any("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{
			"status":  "ok",
			"service": "gateway",
		})
	})

	log.Printf("Gateway running on port %s", port)
	log.Printf("Auth Service: %s", authServiceURL)
	log.Printf("Core Service: %s", coreServiceURL)
	log.Printf("Financial Service: %s", financialServiceURL)
	log.Printf("CRM Service: %s", crmServiceURL)
	log.Printf("Deal Service: %s", dealServiceURL)
	log.Printf("Comm Service: %s", commServiceURL)
	log.Printf("Ops Service: %s", opsServiceURL)
	log.Printf("Calendar Service: %s", calendarServiceURL)
	log.Printf("Portal Service: %s", portalServiceURL)
	log.Printf("AI Service: %s", aiServiceURL)
	log.Printf("Signature Service: %s", signatureServiceURL)

	if err := r.Run(":" + port); err != nil {
		panic(err)
	}
}

func reverseProxy(target string) gin.HandlerFunc {
	targetURL, err := url.Parse(target)
	if err != nil {
		log.Fatalf("Error parsing target URL %s: %v", target, err)
	}

	proxy := httputil.NewSingleHostReverseProxy(targetURL)
	proxy.Transport = &http.Transport{
		ResponseHeaderTimeout: 30 * time.Second,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   10 * time.Second,
	}
	proxy.ErrorHandler = func(w http.ResponseWriter, r *http.Request, e error) {
		log.Printf("Reverse proxy error target=%s method=%s path=%s err=%v", targetURL.String(), r.Method, r.URL.Path, e)
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusBadGateway)
		_, _ = w.Write([]byte(`{"success":false,"message":"Bad Gateway","statusCode":502,"data":null}`))
	}

	return func(c *gin.Context) {
		c.Request.Header.Set("X-Forwarded-Host", c.Request.Header.Get("Host"))

		// Fix for WebSocket connections
		if c.GetHeader("Upgrade") == "websocket" {
			c.Request.Header.Set("Connection", "Upgrade")
			c.Request.Header.Set("Upgrade", "websocket")
		}

		proxy.ServeHTTP(c.Writer, c.Request)
	}
}

func streamingReverseProxy(target string) gin.HandlerFunc {
	targetURL, err := url.Parse(target)
	if err != nil {
		log.Fatalf("Error parsing target URL %s: %v", target, err)
	}

	proxy := httputil.NewSingleHostReverseProxy(targetURL)
	proxy.Transport = &http.Transport{
		ResponseHeaderTimeout: 2 * time.Minute,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   10 * time.Second,
	}
	proxy.FlushInterval = -1
	proxy.ErrorHandler = func(w http.ResponseWriter, r *http.Request, e error) {
		log.Printf("Reverse proxy error target=%s method=%s path=%s err=%v", targetURL.String(), r.Method, r.URL.Path, e)
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusBadGateway)
		_, _ = w.Write([]byte(`{"success":false,"message":"Bad Gateway","statusCode":502,"data":null}`))
	}

	return func(c *gin.Context) {
		c.Request.Header.Set("X-Forwarded-Host", c.Request.Header.Get("Host"))
		proxy.ServeHTTP(c.Writer, c.Request)
	}
}

// securityHeaders moved to pkg/middleware/security.go (Onda 4.4). The
// gateway now uses pkgmw.SecurityHeaders() which provides the same
// headers plus a default Content-Security-Policy.

// Simple IP-based rate limiter for the gateway.
type ipLimiter struct {
	mu       sync.Mutex
	visitors map[string]*visitorEntry
}

type visitorEntry struct {
	tokens   int
	lastSeen time.Time
}

var limiter = &ipLimiter{visitors: make(map[string]*visitorEntry)}

const (
	generalRateLimit = 600 // increased from 300
	authRateLimit    = 20  // requests per minute for auth endpoints
	aiRateLimit      = 30
	refillInterval   = time.Minute
)

func rateLimitMiddleware() gin.HandlerFunc {
	// Cleanup stale entries every 5 minutes
	go func() {
		for {
			time.Sleep(5 * time.Minute)
			limiter.mu.Lock()
			for ip, v := range limiter.visitors {
				if time.Since(v.lastSeen) > 2*time.Hour {
					delete(limiter.visitors, ip)
				}
			}
			limiter.mu.Unlock()
		}
	}()

	return func(c *gin.Context) {
		ip := c.ClientIP()
		path := c.Request.URL.Path
		tenantHeader := c.GetHeader("X-Tenant-Id")

		// Bypass rate limiting for frontend/portal assets and uploads
		if !strings.HasPrefix(path, "/api/") {
			c.Next()
			return
		}

		limit := generalRateLimit
		interval := refillInterval
		endpointGroup := "general"
		if strings.HasPrefix(path, "/api/v1/auth/login") ||
			strings.HasPrefix(path, "/api/v1/auth/register") ||
			strings.HasPrefix(path, "/api/v1/auth/forgot-password") {
			limit = authRateLimit
			endpointGroup = "auth"
		}
		if strings.HasPrefix(path, "/api/v1/ai/") {
			limit = aiRateLimit
			interval = time.Hour
			endpointGroup = "ai"
		}

		key := ip
		if tenantHeader != "" {
			key = key + "|" + tenantHeader
		}
		if limit == authRateLimit {
			key = ip + ":auth"
			if tenantHeader != "" {
				key = ip + "|" + tenantHeader + ":auth"
			}
		}

		limiter.mu.Lock()
		v, exists := limiter.visitors[key]
		if !exists {
			c.Header("X-RateLimit-Limit", strconv.Itoa(limit))
			c.Header("X-RateLimit-Remaining", strconv.Itoa(limit-1))
			limiter.visitors[key] = &visitorEntry{tokens: limit - 1, lastSeen: time.Now()}
			limiter.mu.Unlock()
			c.Next()
			return
		}

		// Refill tokens based on elapsed time
		elapsed := time.Since(v.lastSeen)
		refill := int(elapsed / (interval / time.Duration(limit)))
		if refill > 0 {
			v.tokens += refill
			if v.tokens > limit {
				v.tokens = limit
			}
			v.lastSeen = time.Now()
		}

		if v.tokens <= 0 {
			c.Header("X-RateLimit-Limit", strconv.Itoa(limit))
			c.Header("X-RateLimit-Remaining", "0")
			c.Header("Retry-After", "60")
			limiter.mu.Unlock()
			rateLimitKey := tenantHeader
			if rateLimitKey == "" {
				rateLimitKey = "ip:" + ip
			}
			metrics.IncRateLimitRejected(rateLimitKey, endpointGroup)
			c.AbortWithStatusJSON(http.StatusTooManyRequests, gin.H{
				"error":          "rate limit exceeded, please try again later",
				"endpoint_group": endpointGroup,
				"retry_after_s":  60,
			})
			return
		}

		c.Header("X-RateLimit-Limit", strconv.Itoa(limit))
		c.Header("X-RateLimit-Remaining", strconv.Itoa(v.tokens-1))
		v.tokens--
		limiter.mu.Unlock()
		c.Next()
	}
}
