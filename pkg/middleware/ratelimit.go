// Package middleware — utilitários de middleware HTTP compartilhados entre serviços.
package middleware

import (
	"net/http"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
)

// IPRateLimiter implementa um rate limiter por IP usando token bucket simples.
// Thread-safe; não requer dependência externa.
//
// Uso:
//
//	limiter := middleware.NewIPRateLimiter(60, time.Minute) // 60 req/min por IP
//	router.Use(limiter.Middleware())
type IPRateLimiter struct {
	mu       sync.Mutex
	buckets  map[string]*tokenBucket
	limit    int           // tokens máximos por janela
	window   time.Duration // tamanho da janela
	cleanEvery int         // limpar buckets a cada N requisições
	reqCount   int
}

type tokenBucket struct {
	tokens    int
	windowEnd time.Time
}

// NewIPRateLimiter cria um limiter com `limit` requisições permitidas por
// `window` para cada IP. Limpeza automática de buckets expirados.
func NewIPRateLimiter(limit int, window time.Duration) *IPRateLimiter {
	return &IPRateLimiter{
		buckets:    make(map[string]*tokenBucket),
		limit:      limit,
		window:     window,
		cleanEvery: 500,
	}
}

// Middleware retorna o gin.HandlerFunc para uso em grupos ou rotas.
// Responde 429 Too Many Requests quando o IP esgota a cota na janela.
// Header Retry-After indica quando a janela reinicia.
func (l *IPRateLimiter) Middleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		ip := c.ClientIP()
		if !l.allow(ip) {
			c.Header("Retry-After", "60")
			c.AbortWithStatusJSON(http.StatusTooManyRequests, gin.H{
				"error": "rate limit exceeded — too many requests from this IP",
			})
			return
		}
		c.Next()
	}
}

// RateLimitMiddleware é uma bridge de compatibilidade para serviços que configuram
// por RPS+Burst. Internamente usa janela de 1 segundo com limit=burst.
// Os callers em toca-auth e toca-core usam esta assinatura.
func RateLimitMiddleware(rps float64, burst int) gin.HandlerFunc {
	l := NewIPRateLimiter(burst, time.Second)
	return l.Middleware()
}

func (l *IPRateLimiter) allow(ip string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()

	now := time.Now()

	// Limpeza periódica de buckets expirados para evitar memory leak.
	l.reqCount++
	if l.reqCount%l.cleanEvery == 0 {
		for k, b := range l.buckets {
			if now.After(b.windowEnd) {
				delete(l.buckets, k)
			}
		}
	}

	b, ok := l.buckets[ip]
	if !ok || now.After(b.windowEnd) {
		// Nova janela para este IP.
		l.buckets[ip] = &tokenBucket{
			tokens:    l.limit - 1,
			windowEnd: now.Add(l.window),
		}
		return true
	}

	if b.tokens <= 0 {
		return false
	}
	b.tokens--
	return true
}
