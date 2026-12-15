package middleware

import (
	"net/url"
	"strings"
	"time"

	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/config"
)

// SetupCORS returns a gin middleware that applies the project's standard
// CORS posture from a config.CORSConfig.
//
// The wildcard nuance: gin-contrib/cors refuses to combine AllowOrigins
// and AllowAllOrigins. So when origins is exactly ["*"] we flip the
// AllowAllOrigins flag and clear AllowOrigins — every caller used to
// reimplement this check, so it lives here once.
//
// MaxAge defaults to 12h (the longest preflight cache value browsers
// universally honor). pkg/config validates the wildcard+credentials
// combo at boot, so this factory trusts its input.
func SetupCORS(cfg config.CORSConfig) gin.HandlerFunc {
	base := cors.DefaultConfig()
	base.AllowMethods = cfg.AllowedMethods
	base.AllowHeaders = append(append([]string(nil), cfg.AllowedHeaders...), RequestIDHeader)
	base.ExposeHeaders = mergeExposedHeaders(RequestIDHeader, cfg.ExposeHeaders)
	base.AllowCredentials = cfg.AllowCredentials
	base.MaxAge = 12 * time.Hour

	if len(cfg.AllowedOrigins) == 1 && cfg.AllowedOrigins[0] == "*" {
		base.AllowAllOrigins = true
		base.AllowOrigins = nil
		base.AllowCredentials = false
		return cors.New(base)
	}

	if !HasWildcardOrigin(cfg.AllowedOrigins) {
		base.AllowOrigins = cfg.AllowedOrigins
		return cors.New(base)
	}

	// Wildcard origins (including multi-tenant storefront patterns such as
	// https://*.imoveis.suitee.com.br) must NEVER emit AllowCredentials: true.
	// When explicit origins coexist with wildcard patterns, handle exact
	// origins with cfg.AllowCredentials and wildcard matches without credentials.
	exactOrigins, wildcardOrigins := splitCORSOrigins(cfg.AllowedOrigins)
	hasGlobalWildcard := false
	for _, w := range wildcardOrigins {
		if w == "*" {
			hasGlobalWildcard = true
			break
		}
	}

	wildcardCfg := base
	wildcardCfg.AllowCredentials = false
	if hasGlobalWildcard {
		wildcardCfg.AllowAllOrigins = true
		wildcardCfg.AllowOrigins = nil
	} else {
		wildcardAllowed := append([]string(nil), wildcardOrigins...)
		wildcardCfg.AllowOriginFunc = func(origin string) bool { return OriginAllowed(origin, wildcardAllowed) }
		wildcardCfg.AllowOrigins = nil
	}
	wildcardHandler := cors.New(wildcardCfg)

	if len(exactOrigins) == 0 || !cfg.AllowCredentials {
		if !hasGlobalWildcard && len(exactOrigins) > 0 {
			allAllowed := append([]string(nil), cfg.AllowedOrigins...)
			wildcardCfg.AllowOriginFunc = func(origin string) bool { return OriginAllowed(origin, allAllowed) }
			return cors.New(wildcardCfg)
		}
		return wildcardHandler
	}

	exactCfg := base
	exactCfg.AllowOrigins = exactOrigins
	exactHandler := cors.New(exactCfg)

	return func(c *gin.Context) {
		if OriginAllowed(c.GetHeader("Origin"), exactOrigins) {
			exactHandler(c)
			return
		}
		wildcardHandler(c)
	}
}

func mergeExposedHeaders(required string, configured []string) []string {
	out := make([]string, 0, 1+len(configured))
	seen := make(map[string]struct{}, 1+len(configured))
	add := func(h string) {
		trimmed := strings.TrimSpace(h)
		if trimmed == "" {
			return
		}
		key := strings.ToLower(trimmed)
		if _, ok := seen[key]; ok {
			return
		}
		seen[key] = struct{}{}
		out = append(out, trimmed)
	}
	add(required)
	for _, h := range configured {
		add(h)
	}
	return out
}

func splitCORSOrigins(origins []string) (exact, wildcard []string) {
	for _, o := range origins {
		if strings.Contains(o, "*") {
			wildcard = append(wildcard, o)
		} else if trimmed := strings.TrimSpace(o); trimmed != "" {
			exact = append(exact, trimmed)
		}
	}
	return exact, wildcard
}

// HasWildcardOrigin informa se a lista tem um padrão de subdomínio (`*`).
func HasWildcardOrigin(origins []string) bool {
	for _, o := range origins {
		if strings.Contains(o, "*") {
			return true
		}
	}
	return false
}

// OriginAllowed compara a origem do browser com uma allowlist que pode conter
// exatos e padrões de subdomínio (`https://*.imoveis.suitee.com.br`).
//
// O padrão é ancorado no scheme E no domínio: `*.imoveis.suitee.com.br` aceita
// `a.imoveis.suitee.com.br` e `a.b.imoveis.suitee.com.br`, mas NÃO aceita
// `imoveis.suitee.com.br` (sem subdomínio), `evil-imoveis.suitee.com.br` nem
// `a.imoveis.suitee.com.br.evil.com`.
func OriginAllowed(origin string, allowed []string) bool {
	origin = strings.TrimRight(strings.TrimSpace(origin), "/")
	if origin == "" {
		return false
	}
	for _, pattern := range allowed {
		pattern = strings.TrimRight(strings.TrimSpace(pattern), "/")
		if pattern == "" {
			continue
		}
		if pattern == "*" || pattern == origin {
			return true
		}
		if !strings.Contains(pattern, "*") {
			continue
		}
		if wildcardOriginMatch(origin, pattern) {
			return true
		}
	}
	return false
}

func wildcardOriginMatch(origin, pattern string) bool {
	ou, err := url.Parse(origin)
	if err != nil || ou.Scheme == "" || ou.Host == "" {
		return false
	}
	pu, err := url.Parse(pattern)
	if err != nil || pu.Scheme == "" || pu.Host == "" {
		return false
	}
	if !strings.EqualFold(ou.Scheme, pu.Scheme) {
		return false
	}
	host := strings.ToLower(ou.Hostname())
	phost := strings.ToLower(pu.Hostname())
	parts := strings.SplitN(phost, "*", 2)
	if len(parts) != 2 {
		return false
	}
	prefix, suffix := parts[0], parts[1]
	if !strings.HasPrefix(host, prefix) || !strings.HasSuffix(host, suffix) {
		return false
	}
	// O `*` precisa casar pelo menos um caractere: o apex do domínio não é
	// uma vitrine válida.
	return len(host) > len(prefix)+len(suffix)
}
