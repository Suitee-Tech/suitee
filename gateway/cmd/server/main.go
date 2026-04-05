package main

import (
	"log"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"

	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
)

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}

	authServiceURL := os.Getenv("AUTH_SERVICE_URL")
	if authServiceURL == "" {
		authServiceURL = "http://localhost:8081"
	}

	coreServiceURL := os.Getenv("CORE_SERVICE_URL")
	if coreServiceURL == "" {
		coreServiceURL = "http://localhost:8082"
	}

	financialServiceURL := os.Getenv("FINANCIAL_SERVICE_URL")
	if financialServiceURL == "" {
		financialServiceURL = "http://localhost:8083"
	}

	crmServiceURL := os.Getenv("CRM_SERVICE_URL")
	if crmServiceURL == "" {
		crmServiceURL = "http://localhost:8084"
	}

	dealServiceURL := os.Getenv("DEAL_SERVICE_URL")
	if dealServiceURL == "" {
		dealServiceURL = "http://localhost:8085"
	}

	commServiceURL := os.Getenv("COMM_SERVICE_URL")
	if commServiceURL == "" {
		commServiceURL = "http://localhost:8086"
	}

	opsServiceURL := os.Getenv("OPS_SERVICE_URL")
	if opsServiceURL == "" {
		opsServiceURL = "http://localhost:8087"
	}

	calendarServiceURL := os.Getenv("CALENDAR_SERVICE_URL")
	if calendarServiceURL == "" {
		calendarServiceURL = "http://localhost:8088"
	}

	portalServiceURL := os.Getenv("PORTAL_SERVICE_URL")
	if portalServiceURL == "" {
		portalServiceURL = "http://localhost:8089"
	}

	r := gin.Default()
	r.RedirectTrailingSlash = false

	// CORS Configuration
	config := cors.DefaultConfig()
	config.AllowAllOrigins = true
	config.AllowHeaders = []string{"Origin", "Content-Length", "Content-Type", "Authorization"}
	config.AllowMethods = []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"}
	r.Use(cors.New(config))

	// Setup routes
	r.Any("/api/v1/auth", reverseProxy(authServiceURL))
	r.Any("/api/v1/auth/*path", reverseProxy(authServiceURL))

	r.Any("/api/v1/companies", reverseProxy(authServiceURL))
	r.Any("/api/v1/companies/*path", reverseProxy(authServiceURL))

	r.Any("/api/v1/settings", reverseProxy(authServiceURL))
	r.Any("/api/v1/settings/*path", reverseProxy(authServiceURL))

	// Specialized Services (Specific Paths)
        r.Any("/api/v1/commissions", reverseProxy(financialServiceURL))
	r.Any("/api/v1/commissions/*path", reverseProxy(financialServiceURL))
	r.Any("/api/v1/invoices", reverseProxy(financialServiceURL))
	r.Any("/api/v1/invoices/*path", reverseProxy(financialServiceURL))
	r.Any("/api/v1/transactions", reverseProxy(financialServiceURL))
	r.Any("/api/v1/transactions/*path", reverseProxy(financialServiceURL))
	r.Any("/api/v1/charges", reverseProxy(financialServiceURL))
	r.Any("/api/v1/charges/*path", reverseProxy(financialServiceURL))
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

	r.Any("/api/v1/leads", reverseProxy(crmServiceURL))
	r.Any("/api/v1/leads/*path", reverseProxy(crmServiceURL))
	r.Any("/api/v1/brokers", reverseProxy(crmServiceURL))
	r.Any("/api/v1/brokers/*path", reverseProxy(crmServiceURL))

	r.Any("/api/v1/deals", reverseProxy(dealServiceURL))
	r.Any("/api/v1/deals/*path", reverseProxy(dealServiceURL))
	r.Any("/api/v1/contracts", reverseProxy(dealServiceURL))
	r.Any("/api/v1/contracts/*path", reverseProxy(dealServiceURL))
	r.Any("/api/v1/contract-templates", reverseProxy(dealServiceURL))
	r.Any("/api/v1/contract-templates/*path", reverseProxy(dealServiceURL))
	r.Any("/api/v1/documents", reverseProxy(dealServiceURL))
	r.Any("/api/v1/documents/*path", reverseProxy(dealServiceURL))
	r.Any("/api/v1/portal", reverseProxy(dealServiceURL))
	r.Any("/api/v1/portal/*path", reverseProxy(dealServiceURL))

	r.Any("/api/v1/notifications", reverseProxy(commServiceURL))
	r.Any("/api/v1/notifications/*path", reverseProxy(commServiceURL))
	r.Any("/api/v1/channels", reverseProxy(commServiceURL))
	r.Any("/api/v1/channels/*path", reverseProxy(commServiceURL))
	r.Any("/api/v1/ws", reverseProxy(commServiceURL))
	r.Any("/api/v1/messages", reverseProxy(commServiceURL))
	r.Any("/api/v1/messages/*path", reverseProxy(commServiceURL))
	r.Any("/api/v1/autocomplete", reverseProxy(commServiceURL))
	r.Any("/api/v1/metrics", reverseProxy(commServiceURL))
	r.Any("/api/v1/templates", reverseProxy(commServiceURL))
	r.Any("/api/v1/templates/*path", reverseProxy(commServiceURL))
	r.Any("/uploads/*path", reverseProxy(commServiceURL))

	r.Any("/api/v1/maintenance", reverseProxy(opsServiceURL))
	r.Any("/api/v1/maintenance/*path", reverseProxy(opsServiceURL))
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
	r.Any("/api/v1/partnerships", reverseProxy(coreServiceURL))
	r.Any("/api/v1/partnerships/*path", reverseProxy(coreServiceURL))
	r.Any("/api/v1/company-settings", reverseProxy(coreServiceURL))
	r.Any("/api/v1/company-settings/*path", reverseProxy(coreServiceURL))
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

	r.Run(":" + port)
}

func reverseProxy(target string) gin.HandlerFunc {
	targetURL, err := url.Parse(target)
	if err != nil {
		log.Fatalf("Error parsing target URL %s: %v", target, err)
	}

	proxy := httputil.NewSingleHostReverseProxy(targetURL)

	return func(c *gin.Context) {
		c.Request.Header.Set("X-Forwarded-Host", c.Request.Header.Get("Host"))
		proxy.ServeHTTP(c.Writer, c.Request)
	}
}
