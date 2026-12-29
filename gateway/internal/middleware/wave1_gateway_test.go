package middleware

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/redis/go-redis/v9"
)

func startWriteCountingRESPServer(t *testing.T, setCalls *atomic.Int64) string {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen resp: %v", err)
	}
	t.Cleanup(func() { _ = ln.Close() })

	go func() {
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			go func(c net.Conn) {
				defer c.Close()
				r := bufio.NewReader(c)
				for {
					line, err := r.ReadString('\n')
					if err != nil || !strings.HasPrefix(line, "*") {
						return
					}
					n, err := strconv.Atoi(strings.TrimSpace(line[1:]))
					if err != nil || n <= 0 {
						return
					}
					args := make([]string, n)
					for i := 0; i < n; i++ {
						szLine, err := r.ReadString('\n')
						if err != nil || !strings.HasPrefix(szLine, "$") {
							return
						}
						sz, err := strconv.Atoi(strings.TrimSpace(szLine[1:]))
						if err != nil || sz < 0 {
							return
						}
						buf := make([]byte, sz+2)
						if _, err := io.ReadFull(r, buf); err != nil {
							return
						}
						args[i] = string(buf[:sz])
					}
					cmd := strings.ToUpper(args[0])
					switch cmd {
					case "PING":
						_, _ = c.Write([]byte("+PONG\r\n"))
					case "GET":
						_, _ = c.Write([]byte("$-1\r\n"))
					case "SET":
						setCalls.Add(1)
						_, _ = c.Write([]byte("+OK\r\n"))
					default:
						_, _ = c.Write([]byte(fmt.Sprintf("-ERR unknown %s\r\n", cmd)))
					}
				}
			}(conn)
		}
	}()

	return ln.Addr().String()
}

func TestRedisCache_BypassesCookieApiKeyAndNoStore(t *testing.T) {
	gin.SetMode(gin.TestMode)
	cases := []struct {
		name  string
		hdr   string
		value string
	}{
		{name: "cookie", hdr: "Cookie", value: "session=abc"},
		{name: "api_key", hdr: "X-Api-Key", value: "secret"},
		{name: "no_store", hdr: "Cache-Control", value: "no-store"},
		{name: "websocket", hdr: "Upgrade", value: "websocket"},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var dialCalls atomic.Int64
			rdb := redis.NewClient(&redis.Options{
				Addr: "unused:6379",
				Dialer: func(context.Context, string, string) (net.Conn, error) {
					dialCalls.Add(1)
					return nil, errors.New("redis must not be queried")
				},
			})
			t.Cleanup(func() { _ = rdb.Close() })

			r := gin.New()
			r.Use(RedisCache(rdb))
			r.GET("/api/v1/public/sites/resolve", func(c *gin.Context) {
				c.JSON(http.StatusOK, gin.H{"ok": true})
			})

			req := httptest.NewRequest(http.MethodGet, "/api/v1/public/sites/resolve", nil)
			req.Header.Set(tc.hdr, tc.value)
			w := httptest.NewRecorder()
			r.ServeHTTP(w, req)

			if w.Code != http.StatusOK {
				t.Fatalf("status = %d, want 200", w.Code)
			}
			if got := dialCalls.Load(); got != 0 {
				t.Fatalf("Redis was contacted (%d dial calls) on %s bypass", got, tc.name)
			}
			if w.Header().Get("X-Cache") == "HIT" {
				t.Fatalf("unexpected cache HIT on %s bypass", tc.name)
			}
		})
	}
}

func TestRedisCache_DoesNotStoreSetCookieOrPrivateResponses(t *testing.T) {
	gin.SetMode(gin.TestMode)
	for _, tc := range []struct {
		name string
		hdr  string
		val  string
	}{
		{name: "set_cookie", hdr: "Set-Cookie", val: "sid=1; HttpOnly"},
		{name: "private", hdr: "Cache-Control", val: "private, max-age=60"},
		{name: "no_store", hdr: "Cache-Control", val: "no-store"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var setCalls atomic.Int64
			addr := startWriteCountingRESPServer(t, &setCalls)
			rdb := redis.NewClient(&redis.Options{Addr: addr, Protocol: 2, DisableIdentity: true})
			t.Cleanup(func() { _ = rdb.Close() })

			r := gin.New()
			r.Use(RedisCache(rdb))
			r.GET("/api/v1/public/sites/resolve", func(c *gin.Context) {
				c.Header(tc.hdr, tc.val)
				c.JSON(http.StatusOK, gin.H{"ok": true})
			})

			req := httptest.NewRequest(http.MethodGet, "/api/v1/public/sites/resolve", nil)
			w := httptest.NewRecorder()
			r.ServeHTTP(w, req)

			time.Sleep(30 * time.Millisecond)
			if got := setCalls.Load(); got != 0 {
				t.Fatalf("expected 0 Redis SET calls for %s, got %d", tc.name, got)
			}
		})
	}
}

func TestRateLimiter_AuthRefreshUsesStrictBucketAndAllowsSubStepRetry(t *testing.T) {
	gin.SetMode(gin.TestMode)
	for _, tc := range []struct {
		path  string
		limit int
	}{
		{"/api/v1/auth/refresh", authSessionRateLimit},
		{"/api/v1/auth/reset-password", authRateLimit},
		{"/api/v1/auth/oauth/login", authRateLimit},
	} {
		t.Run(tc.path, func(t *testing.T) {
			engine := gin.New()
			engine.SetTrustedProxies(nil)
			engine.Use(NewIPRateLimiter().Middleware())
			engine.POST(tc.path, func(c *gin.Context) { c.Status(http.StatusOK) })

			for i := 0; i < tc.limit; i++ {
				req := httptest.NewRequest(http.MethodPost, tc.path, nil)
				req.RemoteAddr = "198.51.100.77:1234"
				w := httptest.NewRecorder()
				engine.ServeHTTP(w, req)
				if w.Code != http.StatusOK {
					t.Fatalf("%s req %d = %d, want 200", tc.path, i, w.Code)
				}
			}
			req := httptest.NewRequest(http.MethodPost, tc.path, nil)
			req.RemoteAddr = "198.51.100.77:1234"
			w := httptest.NewRecorder()
			engine.ServeHTTP(w, req)
			if w.Code != http.StatusTooManyRequests {
				t.Fatalf("%s %dth req = %d, want 429", tc.path, tc.limit+1, w.Code)
			}
		})
	}

	// Verifica que tentativas apressadas antes de 1 passo de recarga não sobrescrevem
	// lastSeen (evitando starvation eterno em clientes com retry rápido) e que
	// esgotar `auth_session` não bloqueia `/api/v1/auth/login`.
	l := NewIPRateLimiter()
	subEngine := gin.New()
	subEngine.SetTrustedProxies(nil)
	subEngine.Use(l.Middleware())
	subEngine.POST("/api/v1/auth/refresh", func(c *gin.Context) { c.Status(http.StatusOK) })
	subEngine.POST("/api/v1/auth/login", func(c *gin.Context) { c.Status(http.StatusOK) })

	for i := 0; i < authSessionRateLimit; i++ {
		req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/refresh", nil)
		req.RemoteAddr = "198.51.100.78:1234"
		w := httptest.NewRecorder()
		subEngine.ServeHTTP(w, req)
		if w.Code != http.StatusOK {
			t.Fatalf("warmup %d = %d, want 200", i, w.Code)
		}
	}

	reqLogin := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", nil)
	reqLogin.RemoteAddr = "198.51.100.78:1234"
	wLogin := httptest.NewRecorder()
	subEngine.ServeHTTP(wLogin, reqLogin)
	if wLogin.Code != http.StatusOK {
		t.Fatalf("exhausting auth_session must not block /auth/login: got %d", wLogin.Code)
	}

	l.mu.Lock()
	v := l.visitors["198.51.100.78:auth_session"]
	// authSessionRateLimit=60/min => 1s refill step; probe at 800ms then advance to 1.1s.
	origLastSeen := time.Now().Add(-800 * time.Millisecond)
	v.lastSeen = origLastSeen
	l.mu.Unlock()

	reqEarly := httptest.NewRequest(http.MethodPost, "/api/v1/auth/refresh", nil)
	reqEarly.RemoteAddr = "198.51.100.78:1234"
	wEarly := httptest.NewRecorder()
	subEngine.ServeHTTP(wEarly, reqEarly)
	if wEarly.Code != http.StatusTooManyRequests {
		t.Fatalf("early retry before 1s step got %d, want 429", wEarly.Code)
	}

	l.mu.Lock()
	afterEarlyLastSeen := v.lastSeen
	v.lastSeen = afterEarlyLastSeen.Add(-300 * time.Millisecond)
	l.mu.Unlock()

	if !afterEarlyLastSeen.Equal(origLastSeen) {
		t.Fatalf("lastSeen overwritten on 0-refill probe: got %v, want %v", afterEarlyLastSeen, origLastSeen)
	}

	reqAllowed := httptest.NewRequest(http.MethodPost, "/api/v1/auth/refresh", nil)
	reqAllowed.RemoteAddr = "198.51.100.78:1234"
	wAllowed := httptest.NewRecorder()
	subEngine.ServeHTTP(wAllowed, reqAllowed)
	if wAllowed.Code != http.StatusOK {
		t.Fatalf("retry after accumulated step got %d, want 200", wAllowed.Code)
	}
}
