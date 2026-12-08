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
	"sync"
	"sync/atomic"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/redis/go-redis/v9"
)

func TestRedisCacheBypassesAuthenticatedAndInternalReads(t *testing.T) {
	gin.SetMode(gin.TestMode)
	for _, mode := range []string{"bearer", "query token", "internal key"} {
		t.Run(mode, func(t *testing.T) {
			var calls atomic.Int64
			rdb := redis.NewClient(&redis.Options{Addr: "unused:6379", Dialer: func(context.Context, string, string) (net.Conn, error) {
				calls.Add(1)
				return nil, errors.New("Redis must not be contacted")
			}})
			t.Cleanup(func() { _ = rdb.Close() })
			r := gin.New()
			r.Use(RedisCache(rdb))
			revision := 0
			r.GET("/api/v1/client-portal/overview", func(c *gin.Context) { revision++; c.JSON(200, gin.H{"revision": revision}) })
			for i := 1; i <= 2; i++ {
				path := "/api/v1/client-portal/overview"
				if mode == "query token" {
					path += "?token=test-jwt"
				}
				req := httptest.NewRequest(http.MethodGet, path, nil)
				if mode == "bearer" {
					req.Header.Set("Authorization", "Bearer test-jwt")
				}
				if mode == "internal key" {
					req.Header.Set("X-Internal-Key", "test-internal-key")
				}
				w := httptest.NewRecorder()
				r.ServeHTTP(w, req)
				if w.Code != 200 || w.Header().Get("Cache-Control") != "private, no-store" || revision != i {
					t.Fatalf("read not delegated: %d %s", w.Code, w.Body.String())
				}
			}
			if calls.Load() != 0 {
				t.Fatalf("authenticated read contacted Redis %d times", calls.Load())
			}
		})
	}
}

func startFakeRESPServer(t *testing.T) string {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	t.Cleanup(func() { _ = ln.Close() })

	var mu sync.Mutex
	store := map[string]string{}

	readArray := func(r *bufio.Reader) ([]string, error) {
		line, err := r.ReadString('\n')
		if err != nil {
			return nil, err
		}
		if !strings.HasPrefix(line, "*") {
			return nil, fmt.Errorf("unexpected RESP prefix: %q", line)
		}
		n, err := strconv.Atoi(strings.TrimSpace(line[1:]))
		if err != nil {
			return nil, err
		}
		parts := make([]string, n)
		for i := 0; i < n; i++ {
			hdr, err := r.ReadString('\n')
			if err != nil {
				return nil, err
			}
			sz, err := strconv.Atoi(strings.TrimSpace(strings.TrimPrefix(hdr, "$")))
			if err != nil {
				return nil, err
			}
			buf := make([]byte, sz+2)
			if _, err := io.ReadFull(r, buf); err != nil {
				return nil, err
			}
			parts[i] = string(buf[:sz])
		}
		return parts, nil
	}

	go func() {
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			go func(c net.Conn) {
				defer func() { _ = c.Close() }()
				r := bufio.NewReader(c)
				for {
					args, err := readArray(r)
					if err != nil {
						return
					}
					if len(args) == 0 {
						continue
					}
					switch strings.ToUpper(args[0]) {
					case "PING":
						_, _ = io.WriteString(c, "+PONG\r\n")
					case "HELLO":
						_, _ = io.WriteString(c, "-ERR unknown command 'HELLO'\r\n")
					case "CLIENT":
						_, _ = io.WriteString(c, "+OK\r\n")
					case "GET":
						mu.Lock()
						v, ok := store[args[1]]
						mu.Unlock()
						if !ok {
							_, _ = io.WriteString(c, "$-1\r\n")
						} else {
							_, _ = fmt.Fprintf(c, "$%d\r\n%s\r\n", len(v), v)
						}
					case "SET":
						mu.Lock()
						store[args[1]] = args[2]
						mu.Unlock()
						_, _ = io.WriteString(c, "+OK\r\n")
					default:
						t.Logf("unexpected RESP cmd: %#v", args)
						_, _ = io.WriteString(c, "+OK\r\n")
					}
				}
			}(conn)
		}
	}()
	return ln.Addr().String()
}

func TestRedisCachePreservesContentTypeOnHit(t *testing.T) {
	gin.SetMode(gin.TestMode)
	addr := startFakeRESPServer(t)
	rdb := redis.NewClient(&redis.Options{Addr: addr, Protocol: 2, DisableIdentity: true})
	t.Cleanup(func() { _ = rdb.Close() })

	r := gin.New()
	r.Use(RedisCache(rdb))
	hits := 0
	r.GET("/api/v1/calendar/public/appointments/1/calendar.ics", func(c *gin.Context) {
		hits++
		c.Data(http.StatusOK, "text/calendar; charset=utf-8", []byte("BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n"))
	})

	req1 := httptest.NewRequest(http.MethodGet, "/api/v1/calendar/public/appointments/1/calendar.ics", nil)
	w1 := httptest.NewRecorder()
	r.ServeHTTP(w1, req1)
	if w1.Code != http.StatusOK || !strings.Contains(w1.Header().Get("Content-Type"), "text/calendar") {
		t.Fatalf("first miss failed: %d ct=%q body=%q", w1.Code, w1.Header().Get("Content-Type"), w1.Body.String())
	}

	req2 := httptest.NewRequest(http.MethodGet, "/api/v1/calendar/public/appointments/1/calendar.ics", nil)
	w2 := httptest.NewRecorder()
	r.ServeHTTP(w2, req2)
	if w2.Code != http.StatusOK || w2.Header().Get("X-Cache") != "HIT" {
		t.Fatalf("second request expected cache HIT, got status=%d X-Cache=%q", w2.Code, w2.Header().Get("X-Cache"))
	}
	if !strings.Contains(w2.Header().Get("Content-Type"), "text/calendar") {
		t.Fatalf("cache HIT overwrote Content-Type: got %q", w2.Header().Get("Content-Type"))
	}
	if hits != 1 {
		t.Fatalf("expected 1 upstream execution, got %d", hits)
	}
}

func TestRedisCacheIsolatesByHostSiteHostAndOrigin(t *testing.T) {
	gin.SetMode(gin.TestMode)
	addr := startFakeRESPServer(t)
	rdb := redis.NewClient(&redis.Options{Addr: addr, Protocol: 2, DisableIdentity: true})
	t.Cleanup(func() { _ = rdb.Close() })

	r := gin.New()
	r.Use(RedisCache(rdb))
	hits := 0
	r.GET("/api/v1/public/sites/resolve", func(c *gin.Context) {
		hits++
		c.JSON(http.StatusOK, gin.H{"host": c.Request.Host, "site_host": c.GetHeader("X-Site-Host"), "origin": c.GetHeader("Origin"), "hit": hits})
	})

	makeReq := func(host, siteHost, origin string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, "/api/v1/public/sites/resolve", nil)
		req.Host = host
		if siteHost != "" {
			req.Header.Set("X-Site-Host", siteHost)
		}
		if origin != "" {
			req.Header.Set("Origin", origin)
		}
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		return w
	}

	w1 := makeReq("tenant-a.imoveis.suitee.com.br", "tenant-a.imoveis.suitee.com.br", "https://tenant-a.imoveis.suitee.com.br")
	if w1.Header().Get("X-Cache") == "HIT" {
		t.Fatalf("first request must miss")
	}
	// Different X-Site-Host must miss even on identical path
	w2 := makeReq("api.suitee.com.br", "tenant-b.imoveis.suitee.com.br", "https://tenant-b.imoveis.suitee.com.br")
	if w2.Header().Get("X-Cache") == "HIT" || !strings.Contains(w2.Body.String(), "tenant-b") {
		t.Fatalf("different X-Site-Host poisoned cache: headers=%v body=%s", w2.Header(), w2.Body.String())
	}
	// Different Host must miss even without X-Site-Host
	w3 := makeReq("tenant-c.com.br", "", "")
	if w3.Header().Get("X-Cache") == "HIT" || !strings.Contains(w3.Body.String(), "tenant-c.com.br") {
		t.Fatalf("different Host poisoned cache: headers=%v body=%s", w3.Header(), w3.Body.String())
	}
	// Repeat of w1 hits cached response
	w4 := makeReq("TENANT-A.imoveis.suitee.com.br", "tenant-a.imoveis.suitee.com.br", "https://tenant-a.imoveis.suitee.com.br")
	if w4.Header().Get("X-Cache") != "HIT" || !strings.Contains(w4.Body.String(), "tenant-a") {
		t.Fatalf("normalized repeat request should HIT tenant-a cache, got %v %s", w4.Header(), w4.Body.String())
	}
	if hits != 3 {
		t.Fatalf("expected 3 upstream hits across 3 hosts + 1 normalized repeat, got %d", hits)
	}
}
