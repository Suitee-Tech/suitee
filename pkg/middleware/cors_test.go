package middleware

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/config"
)

func init() {
	gin.SetMode(gin.TestMode)
}

// SetupCORS must echo the configured origin for non-wildcard configs.
// Regression: if a service accidentally passed a wildcard credentials
// combo, gin-contrib/cors would silently emit "*" — the boot-time
// validator in pkg/config blocks that; this test makes sure we don't
// rely on the library doing the right thing.
func TestSetupCORS_ExplicitOrigin(t *testing.T) {
	r := gin.New()
	r.Use(SetupCORS(config.CORSConfig{
		AllowedOrigins:   []string{"https://app.toca.dev"},
		AllowedMethods:   []string{"GET", "POST"},
		AllowedHeaders:   []string{"Authorization", "Content-Type"},
		AllowCredentials: true,
	}))
	r.GET("/", func(c *gin.Context) { c.Status(http.StatusOK) })

	req := httptest.NewRequest(http.MethodOptions, "/", nil)
	req.Header.Set("Origin", "https://app.toca.dev")
	req.Header.Set("Access-Control-Request-Method", "GET")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if got := w.Header().Get("Access-Control-Allow-Origin"); got != "https://app.toca.dev" {
		t.Fatalf("Access-Control-Allow-Origin: want %q, got %q", "https://app.toca.dev", got)
	}
	if got := w.Header().Get("Access-Control-Allow-Credentials"); got != "true" {
		t.Fatalf("Access-Control-Allow-Credentials: want %q, got %q", "true", got)
	}
}

// Wildcard origin must trigger AllowAllOrigins mode. The library
// errors out at setup time if both AllowOrigins=["*"] and any other
// origin config are set together, so the factory handles the swap.
func TestSetupCORS_Wildcard(t *testing.T) {
	r := gin.New()
	r.Use(SetupCORS(config.CORSConfig{
		AllowedOrigins:   []string{"*"},
		AllowedMethods:   []string{"GET"},
		AllowedHeaders:   []string{"Content-Type"},
		AllowCredentials: false,
	}))
	r.GET("/", func(c *gin.Context) { c.Status(http.StatusOK) })

	req := httptest.NewRequest(http.MethodOptions, "/", nil)
	req.Header.Set("Origin", "https://random.example")
	req.Header.Set("Access-Control-Request-Method", "GET")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if got := w.Header().Get("Access-Control-Allow-Origin"); got != "*" {
		t.Fatalf("wildcard origin: want %q, got %q", "*", got)
	}
}

func TestSetupCORS_WildcardNeverSendsCredentialsWhileExactKeepsThem(t *testing.T) {
	r := gin.New()
	r.Use(SetupCORS(config.CORSConfig{
		AllowedOrigins:   []string{"https://app.toca.dev", "https://*.imoveis.suitee.com.br"},
		AllowedMethods:   []string{"GET", "POST", "OPTIONS"},
		AllowedHeaders:   []string{"Authorization", "Content-Type"},
		AllowCredentials: true,
	}))
	r.GET("/", func(c *gin.Context) { c.Status(http.StatusOK) })

	// Exact origin keeps AllowCredentials: true
	reqExact := httptest.NewRequest(http.MethodGet, "/", nil)
	reqExact.Header.Set("Origin", "https://app.toca.dev")
	wExact := httptest.NewRecorder()
	r.ServeHTTP(wExact, reqExact)
	if got := wExact.Header().Get("Access-Control-Allow-Origin"); got != "https://app.toca.dev" {
		t.Fatalf("exact origin ACAO: want %q, got %q", "https://app.toca.dev", got)
	}
	if got := wExact.Header().Get("Access-Control-Allow-Credentials"); got != "true" {
		t.Fatalf("exact origin ACAC: want %q, got %q", "true", got)
	}

	// Subdomain wildcard matches origin but must never receive AllowCredentials: true
	reqWild := httptest.NewRequest(http.MethodGet, "/", nil)
	reqWild.Header.Set("Origin", "https://acme.imoveis.suitee.com.br")
	wWild := httptest.NewRecorder()
	r.ServeHTTP(wWild, reqWild)
	if got := wWild.Header().Get("Access-Control-Allow-Origin"); got != "https://acme.imoveis.suitee.com.br" {
		t.Fatalf("wildcard origin ACAO: want %q, got %q", "https://acme.imoveis.suitee.com.br", got)
	}
	if got := wWild.Header().Get("Access-Control-Allow-Credentials"); got != "" {
		t.Fatalf("wildcard origin must not emit Allow-Credentials, got %q", got)
	}

	// Global "*" with AllowCredentials=true also forces credentials off
	rAll := gin.New()
	rAll.Use(SetupCORS(config.CORSConfig{
		AllowedOrigins:   []string{"*"},
		AllowedMethods:   []string{"GET"},
		AllowedHeaders:   []string{"Content-Type"},
		AllowCredentials: true,
	}))
	rAll.GET("/", func(c *gin.Context) { c.Status(http.StatusOK) })
	reqAll := httptest.NewRequest(http.MethodGet, "/", nil)
	reqAll.Header.Set("Origin", "https://evil.example")
	wAll := httptest.NewRecorder()
	rAll.ServeHTTP(wAll, reqAll)
	if got := wAll.Header().Get("Access-Control-Allow-Credentials"); got != "" {
		t.Fatalf("global wildcard must not emit Allow-Credentials, got %q", got)
	}
}

func TestSetupCORS_ExposesConfiguredHeaders(t *testing.T) {
	r := gin.New()
	r.Use(SetupCORS(config.CORSConfig{
		AllowedOrigins:   []string{"https://app.toca.dev"},
		AllowedMethods:   []string{"GET"},
		AllowedHeaders:   []string{"Authorization"},
		ExposeHeaders:    []string{"Content-Disposition", "X-Dimob-Warnings", RequestIDHeader},
		AllowCredentials: true,
	}))
	r.GET("/", func(c *gin.Context) { c.Status(http.StatusOK) })

	req := httptest.NewRequest(http.MethodGet, "/", nil)
	req.Header.Set("Origin", "https://app.toca.dev")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	exposed := w.Header().Get("Access-Control-Expose-Headers")
	for _, want := range []string{RequestIDHeader, "Content-Disposition", "X-Dimob-Warnings"} {
		if !containsFoldHeader(exposed, want) {
			t.Fatalf("expected %q in Access-Control-Expose-Headers, got %q", want, exposed)
		}
	}
}

func containsFoldHeader(headerVal, target string) bool {
	for _, part := range splitCommaHeaders(headerVal) {
		if strings.EqualFold(part, target) {
			return true
		}
	}
	return false
}

func splitCommaHeaders(v string) []string {
	var out []string
	start := 0
	for i := 0; i <= len(v); i++ {
		if i == len(v) || v[i] == ',' {
			s := v[start:i]
			for len(s) > 0 && s[0] == ' ' {
				s = s[1:]
			}
			for len(s) > 0 && s[len(s)-1] == ' ' {
				s = s[:len(s)-1]
			}
			if s != "" {
				out = append(out, s)
			}
			start = i + 1
		}
	}
	return out
}
