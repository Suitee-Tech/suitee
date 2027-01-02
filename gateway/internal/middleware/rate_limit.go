package middleware

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"os"
	stdpath "path"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/metrics"
	"github.com/redis/go-redis/v9"
)

const (
	defaultGeneralRateLimit = 3000
	authRateLimit           = 20
	webhookRateLimit        = 300
	webhook404RateLimit     = 60
	// authSessionRateLimit isolates cookie refresh and tenant context switches
	// from credential/OTP/brute-force routes so reloads and multi-tab sessions
	// cannot lock users out of /auth/login (or burn the 20/min bucket in pairs).
	authSessionRateLimit = 60
	// aiRateLimit é o teto de chamadas ao MODELO por janela. O painel do
	// assistente é conversacional: abrir a aba consome `/ai/tools` e
	// `/ai/conversations`, cada mensagem consome `/ai/chat` e a lista de
	// sugestões pode ser refeita a cada troca de tela. Com 30 por HORA (o valor
	// anterior) uma sessão normal de uso esgotava o bucket em minutos e o
	// painel passava a responder 429 — que a interface mostrava como "não
	// consegui concluir essa solicitação" / "resposta interrompida".
	aiRateLimit    = 120
	aiRefillWindow = 5 * time.Minute
	refillInterval = time.Minute
)

// generalRateLimit is resolved once at startup so the env var is read
// before any middleware handler runs (avoiding per-request os.Getenv).
var generalRateLimit = resolveGeneralRateLimit()

// aiRateLimitPerWindow permite ajustar o teto do assistente por ambiente
// (custo de modelo varia por provedor/plano) sem recompilar.
var aiRateLimitPerWindow = resolveAiRateLimit()

func resolveAiRateLimit() int {
	if v := strings.TrimSpace(os.Getenv("GATEWAY_AI_RATE_LIMIT")); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			return n
		}
	}
	return aiRateLimit
}

func resolveGeneralRateLimit() int {
	if v := strings.TrimSpace(os.Getenv("GATEWAY_RATE_LIMIT_PER_MIN")); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			return n
		}
	}
	return defaultGeneralRateLimit
}

type IPRateLimiter struct {
	mu          sync.Mutex
	visitors    map[string]*visitorEntry
	cleanupOnce sync.Once
	rdb         *redis.Client
}

type visitorEntry struct {
	tokens   int
	lastSeen time.Time
}

var rateLimitIncrScript = redis.NewScript(`
local current = redis.call("INCR", KEYS[1])
if current == 1 then
  redis.call("PEXPIRE", KEYS[1], ARGV[1])
end
local ttl = redis.call("PTTL", KEYS[1])
return {current, ttl}
`)

func NewIPRateLimiter() *IPRateLimiter {
	return &IPRateLimiter{visitors: make(map[string]*visitorEntry)}
}

// NewIPRateLimiterWithRedis compartilha o limite por IP via Redis entre réplicas do gateway,
// mantendo fallback automático em memória se o Redis estiver ausente ou indisponível.
func NewIPRateLimiterWithRedis(rdb *redis.Client) *IPRateLimiter {
	return &IPRateLimiter{visitors: make(map[string]*visitorEntry), rdb: rdb}
}

func isPaymentWebhookPath(path string) bool {
	return path == "/webhooks/payment" || strings.HasPrefix(path, "/webhooks/payment/")
}

func isAuthSessionRateLimitPath(method, path string) bool {
	if method != http.MethodPost {
		return false
	}
	return path == "/api/v1/auth/refresh" ||
		path == "/api/v1/auth/portal/refresh" ||
		path == "/api/v1/auth/switch-context" ||
		path == "/api/v1/auth/switch-company"
}

func isStrictAuthRateLimitPath(method, path string) bool {
	if strings.HasPrefix(path, "/api/v1/auth/login") ||
		strings.HasPrefix(path, "/api/v1/auth/register") ||
		strings.HasPrefix(path, "/api/v1/auth/email/verify") ||
		strings.HasPrefix(path, "/api/v1/auth/forgot-password") ||
		strings.HasPrefix(path, "/api/v1/auth/reset-password") ||
		strings.HasPrefix(path, "/api/v1/auth/oauth/") ||
		strings.HasPrefix(path, "/api/v1/auth/invitations/") ||
		strings.HasPrefix(path, "/api/v1/auth/check-email") ||
		strings.HasPrefix(path, "/api/v1/auth/check-phone") ||
		strings.HasPrefix(path, "/api/v1/auth/otp/") ||
		strings.HasPrefix(path, "/api/v1/auth/portal/") ||
		strings.HasPrefix(path, "/api/v1/auth/accept-invite") ||
		strings.HasPrefix(path, "/api/v1/auth/security-code/") ||
		strings.HasPrefix(path, "/api/v1/settings/change-password") {
		return true
	}
	if strings.HasPrefix(path, "/api/v1/auth/2fa/") && method != http.MethodGet {
		return true
	}
	if strings.HasPrefix(path, "/api/v1/settings/security-policy") && method != http.MethodGet {
		return true
	}
	return false
}

func (l *IPRateLimiter) allowRedis(ctx context.Context, redisKey string, limit int, interval time.Duration) (remaining int, retryAfterSec int, allowed bool, ok bool) {
	if l.rdb == nil {
		return 0, 0, true, false
	}
	rctx, cancel := context.WithTimeout(ctx, 250*time.Millisecond)
	defer cancel()
	res, err := rateLimitIncrScript.Run(rctx, l.rdb, []string{redisKey}, interval.Milliseconds()).Result()
	if err != nil {
		return 0, 0, true, false
	}
	pair, okPair := res.([]interface{})
	if !okPair || len(pair) < 2 {
		return 0, 0, true, false
	}
	count, okCnt := pair[0].(int64)
	pttlMs, _ := pair[1].(int64)
	if !okCnt {
		return 0, 0, true, false
	}
	if int(count) > limit {
		espera := int((pttlMs + 999) / 1000)
		if espera < 1 {
			espera = 1
		}
		return 0, espera, false, true
	}
	return limit - int(count), 0, true, true
}

func (l *IPRateLimiter) allowInMem(key string, limit int, interval time.Duration) (remaining int, retryAfterSec int, allowed bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	v, exists := l.visitors[key]
	if !exists {
		l.visitors[key] = &visitorEntry{tokens: limit - 1, lastSeen: time.Now()}
		return limit - 1, 0, true
	}
	now := time.Now()
	step := interval / time.Duration(limit)
	if step <= 0 {
		step = time.Millisecond
	}
	elapsed := now.Sub(v.lastSeen)
	refill := int(elapsed / step)
	if refill > 0 {
		v.tokens += refill
		if v.tokens >= limit {
			v.tokens = limit
			v.lastSeen = now
		} else {
			v.lastSeen = v.lastSeen.Add(time.Duration(refill) * step)
		}
	}
	if v.tokens <= 0 {
		espera := int((interval / time.Duration(limit)).Seconds())
		if espera < 1 {
			espera = 1
		}
		return 0, espera, false
	}
	v.tokens--
	return v.tokens, 0, true
}

func (l *IPRateLimiter) isWebhook404Blocked(ctx context.Context, ip string) (bool, int) {
	fp := identityFingerprint(ip)
	if l.rdb != nil {
		rctx, cancel := context.WithTimeout(ctx, 250*time.Millisecond)
		defer cancel()
		redisKey := "gw:rl:webhook_404:" + fp
		val, err := l.rdb.Get(rctx, redisKey).Int64()
		if err == nil && int(val) >= webhook404RateLimit {
			pttl, _ := l.rdb.PTTL(rctx, redisKey).Result()
			espera := int((pttl.Milliseconds() + 999) / 1000)
			if espera < 1 {
				espera = 1
			}
			return true, espera
		}
		if err == nil || err == redis.Nil {
			return false, 0
		}
	}
	key := ip + ":webhook_404_check"
	l.mu.Lock()
	defer l.mu.Unlock()
	v, exists := l.visitors[key]
	if !exists {
		return false, 0
	}
	if time.Since(v.lastSeen) >= refillInterval {
		delete(l.visitors, key)
		return false, 0
	}
	if v.tokens >= webhook404RateLimit {
		espera := int((refillInterval - time.Since(v.lastSeen)).Seconds())
		if espera < 1 {
			espera = 1
		}
		return true, espera
	}
	return false, 0
}

func (l *IPRateLimiter) recordWebhook404(ctx context.Context, ip string) {
	fp := identityFingerprint(ip)
	if l.rdb != nil {
		rctx, cancel := context.WithTimeout(ctx, 250*time.Millisecond)
		defer cancel()
		redisKey := "gw:rl:webhook_404:" + fp
		if _, err := rateLimitIncrScript.Run(rctx, l.rdb, []string{redisKey}, refillInterval.Milliseconds()).Result(); err == nil {
			return
		}
	}
	key := ip + ":webhook_404_check"
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	v, exists := l.visitors[key]
	if !exists || now.Sub(v.lastSeen) >= refillInterval {
		l.visitors[key] = &visitorEntry{tokens: 1, lastSeen: now}
		return
	}
	v.tokens++
}

func (l *IPRateLimiter) Middleware() gin.HandlerFunc {
	l.cleanupOnce.Do(func() {
		go func() {
			for {
				time.Sleep(5 * time.Minute)
				l.mu.Lock()
				for ip, v := range l.visitors {
					if time.Since(v.lastSeen) > 2*time.Hour {
						delete(l.visitors, ip)
					}
				}
				l.mu.Unlock()
			}
		}()
	})

	return func(c *gin.Context) {
		// SECURITY (achado A16 da revisão de permissões de 2026-09-19): a
		// identidade do bucket é o IP resolvido pela política de proxies
		// confiáveis (pkg/middleware.ApplyTrustedProxies) e NADA mais. Até o P2
		// a chave era `ip + "|" + X-Tenant-Id`, ou seja, dois cabeçalhos do
		// cliente: bastava rotacionar o tenant para ganhar um bucket novo por
		// requisição e derrubar o limite de 20/min de /auth/login.
		ip := c.ClientIP()
		path := stdpath.Clean(c.Request.URL.Path)
		isWebhook := isPaymentWebhookPath(path)

		if !strings.HasPrefix(path, "/api/") && !isWebhook {
			c.Next()
			return
		}

		// Anti-enumeration limiter for /webhooks/payment/*: only 404 responses
		// consume this bucket, so scanners cannot starve valid webhook keys.
		if isWebhook {
			if blocked, retrySec := l.isWebhook404Blocked(c.Request.Context(), ip); blocked {
				c.Header("Retry-After", strconv.Itoa(retrySec))
				metrics.IncRateLimitRejected("ip:"+identityFingerprint(ip), "payment_webhook_404")
				c.AbortWithStatusJSON(http.StatusTooManyRequests, gin.H{
					"error":          "rate limit exceeded, please try again later",
					"endpoint_group": "payment_webhook_404",
					"retry_after_s":  retrySec,
				})
				return
			}
		}

		limit := generalRateLimit
		interval := refillInterval
		endpointGroup := "general"
		if isWebhook {
			limit = webhookRateLimit
			endpointGroup = "payment_webhook"
		} else if isAuthSessionRateLimitPath(c.Request.Method, path) {
			limit = authSessionRateLimit
			endpointGroup = "auth_session"
		} else if isStrictAuthRateLimitPath(c.Request.Method, path) {
			limit = authRateLimit
			endpointGroup = "auth"
		}
		// O bucket estrito cobre as rotas que CHAMAM O MODELO. As demais rotas
		// do assistente (`/ai/tools`, `/ai/conversations`, `/ai/health`) são
		// leitura barata e ficavam consumindo o mesmo teto — abrir o painel
		// gastava cota de conversa sem nenhuma inferência.
		if path == "/api/v1/ai/chat" || strings.HasPrefix(path, "/api/v1/ai/suggestions") {
			limit = aiRateLimitPerWindow
			interval = aiRefillWindow
			endpointGroup = "ai"
		}

		if path == "/api/v1/client-errors" {
			limit = 20
			endpointGroup = "diagnostics"
		}

		// Rate-limit client portal payment-link reissue requests to prevent operator spam.
		if c.Request.Method == http.MethodPost &&
			strings.HasPrefix(path, "/api/v1/client-portal/charges/") &&
			strings.HasSuffix(path, "/request-link") {
			limit = 10
			endpointGroup = "portal_link_request"
		}
		if strings.HasPrefix(path, "/api/v1/public/sandbox-checkout/") {
			limit = 30
			endpointGroup = "sandbox_checkout"
		}

		// Em múltiplas réplicas ECS, limita endpoints sensíveis de autenticação/IA via Redis compartilhado.
		if l.rdb != nil && endpointGroup != "general" {
			redisKey := "gw:rl:" + endpointGroup + ":" + identityFingerprint(ip)
			if rem, retrySec, allowed, handled := l.allowRedis(c.Request.Context(), redisKey, limit, interval); handled {
				c.Header("X-RateLimit-Limit", strconv.Itoa(limit))
				c.Header("X-RateLimit-Remaining", strconv.Itoa(rem))
				if !allowed {
					c.Header("Retry-After", strconv.Itoa(retrySec))
					metrics.IncRateLimitRejected("ip:"+identityFingerprint(ip), endpointGroup)
					c.AbortWithStatusJSON(http.StatusTooManyRequests, gin.H{
						"error":          "rate limit exceeded, please try again later",
						"endpoint_group": endpointGroup,
						"retry_after_s":  retrySec,
					})
					return
				}
				c.Next()
				if isWebhook && c.Writer.Status() == http.StatusNotFound {
					l.recordWebhook404(c.Request.Context(), ip)
				}
				return
			}
		}

		// Chave do bucket: identidade (IP confiável) + grupo do endpoint. Nunca
		// um cabeçalho do cliente nem webhook_key cru.
		key := ip + ":" + endpointGroup
		rem, retrySec, allowed := l.allowInMem(key, limit, interval)
		c.Header("X-RateLimit-Limit", strconv.Itoa(limit))
		c.Header("X-RateLimit-Remaining", strconv.Itoa(rem))
		if !allowed {
			c.Header("Retry-After", strconv.Itoa(retrySec))
			metrics.IncRateLimitRejected("ip:"+identityFingerprint(ip), endpointGroup)
			c.AbortWithStatusJSON(http.StatusTooManyRequests, gin.H{
				"error":          "rate limit exceeded, please try again later",
				"endpoint_group": endpointGroup,
				"retry_after_s":  retrySec,
			})
			return
		}
		c.Next()
		if isWebhook && c.Writer.Status() == http.StatusNotFound {
			l.recordWebhook404(c.Request.Context(), ip)
		}
	}
}

// identityFingerprint devolve um prefixo estável de SHA-256 do IP para uso como
// label de métrica: correlaciona ocorrências do mesmo cliente sem publicar o IP
// cru e sem deixar o cliente escolher o valor do label.
func identityFingerprint(ip string) string {
	if ip == "" {
		return "unknown"
	}
	sum := sha256.Sum256([]byte(ip))
	return hex.EncodeToString(sum[:16])
}
