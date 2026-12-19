package service

import (
	"bufio"
	"context"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/redis/go-redis/v9"

	"github.com/oginoino/toca/pkg/clients"
)

// miniRESPStub implements just enough Redis RESP2 (HELLO/AUTH/GET/SET/DEL) in-memory
// to verify OpenWAService caching behavior without external dependencies.
func miniRESPStub(t *testing.T) *redis.Client {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	t.Cleanup(func() { _ = ln.Close() })

	var mu sync.Mutex
	store := make(map[string]string)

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
					args, err := readRESPArray(r)
					if err != nil || len(args) == 0 {
						return
					}
					cmd := strings.ToUpper(args[0])
					switch cmd {
					case "CLIENT", "AUTH", "PING", "QUIT":
						_, _ = io.WriteString(c, "+OK\r\n")
					case "HELLO":
						_, _ = io.WriteString(c, "*0\r\n")
					case "GET":
						mu.Lock()
						val, ok := store[args[1]]
						mu.Unlock()
						if !ok {
							_, _ = io.WriteString(c, "$-1\r\n")
						} else {
							_, _ = io.WriteString(c, "$"+strconv.Itoa(len(val))+"\r\n"+val+"\r\n")
						}
					case "SET":
						mu.Lock()
						store[args[1]] = args[2]
						mu.Unlock()
						_, _ = io.WriteString(c, "+OK\r\n")
					case "DEL":
						deleted := 0
						mu.Lock()
						for _, k := range args[1:] {
							if _, ok := store[k]; ok {
								delete(store, k)
								deleted++
							}
						}
						mu.Unlock()
						_, _ = io.WriteString(c, ":"+strconv.Itoa(deleted)+"\r\n")
					default:
						_, _ = io.WriteString(c, "+OK\r\n")
					}
				}
			}(conn)
		}
	}()

	return redis.NewClient(&redis.Options{
		Addr:     ln.Addr().String(),
		Protocol: 2,
	})
}

func readRESPArray(r *bufio.Reader) ([]string, error) {
	line, err := r.ReadString('\n')
	if err != nil {
		return nil, err
	}
	line = strings.TrimSuffix(strings.TrimSuffix(line, "\n"), "\r")
	if !strings.HasPrefix(line, "*") {
		return strings.Fields(line), nil
	}
	n, err := strconv.Atoi(line[1:])
	if err != nil || n <= 0 {
		return nil, io.EOF
	}
	out := make([]string, 0, n)
	for i := 0; i < n; i++ {
		hdr, err := r.ReadString('\n')
		if err != nil {
			return nil, err
		}
		hdr = strings.TrimSuffix(strings.TrimSuffix(hdr, "\n"), "\r")
		if !strings.HasPrefix(hdr, "$") {
			return nil, io.ErrUnexpectedEOF
		}
		sz, err := strconv.Atoi(hdr[1:])
		if err != nil || sz < 0 {
			out = append(out, "")
			continue
		}
		buf := make([]byte, sz+2)
		if _, err := io.ReadFull(r, buf); err != nil {
			return nil, err
		}
		out = append(out, string(buf[:sz]))
	}
	return out, nil
}

func TestOpenWAService_GetSessionStatus_DoesNotCacheQRRequiredInRedis(t *testing.T) {
	const tenantID = "tenant-qr-cache"
	const uuid = "uuid-qr-cache"
	var qrCalls atomic.Int32

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/api/sessions":
			_, _ = w.Write([]byte(`[{"id":"` + uuid + `","name":"` + tenantID + `","status":"qr_ready"}]`))
		case "/api/sessions/" + uuid + "/qr":
			qrCalls.Add(1)
			_, _ = w.Write([]byte(`{"qrCode":"data:image/png;base64,FRESH_QR"}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	cl, err := clients.NewOpenWAClient(clients.OpenWAConfig{
		APIKey:  "test-key",
		BaseURL: srv.URL,
		Timeout: 2 * time.Second,
	})
	if err != nil {
		t.Fatalf("NewOpenWAClient: %v", err)
	}

	rdb := miniRESPStub(t)
	defer rdb.Close()

	svc := NewOpenWAService(OpenWAServiceConfig{
		Client: cl,
		Redis:  rdb,
	})

	for i := 1; i <= 2; i++ {
		sess, err := svc.GetSessionStatus(context.Background(), tenantID)
		if err != nil {
			t.Fatalf("call %d GetSessionStatus: %v", i, err)
		}
		if sess.Status != clients.OpenWASessionStatusQRRequired {
			t.Fatalf("call %d Status = %q, want QR_REQUIRED", i, sess.Status)
		}
		if sess.QRCode != "FRESH_QR" {
			t.Fatalf("call %d QRCode = %q, want FRESH_QR (must never return empty cached QR)", i, sess.QRCode)
		}
	}
	if qrCalls.Load() != 2 {
		t.Fatalf("expected 2 direct OpenWA /qr calls without Redis poisoning, got %d", qrCalls.Load())
	}
}

func TestOpenWAService_GetSessionStatus_CachesConnectedInRedis(t *testing.T) {
	const tenantID = "tenant-connected-cache"
	const uuid = "uuid-connected-cache"
	var apiCalls atomic.Int32

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		apiCalls.Add(1)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`[{"id":"` + uuid + `","name":"` + tenantID + `","status":"ready","phone":"5511999990000"}]`))
	}))
	defer srv.Close()

	cl, err := clients.NewOpenWAClient(clients.OpenWAConfig{
		APIKey:  "test-key",
		BaseURL: srv.URL,
		Timeout: 2 * time.Second,
	})
	if err != nil {
		t.Fatalf("NewOpenWAClient: %v", err)
	}

	rdb := miniRESPStub(t)
	defer rdb.Close()

	svc := NewOpenWAService(OpenWAServiceConfig{
		Client: cl,
		Redis:  rdb,
	})

	for i := 1; i <= 2; i++ {
		sess, err := svc.GetSessionStatus(context.Background(), tenantID)
		if err != nil {
			t.Fatalf("call %d: %v", i, err)
		}
		if sess.Status != clients.OpenWASessionStatusConnected || sess.Phone != "5511999990000" {
			t.Fatalf("call %d got %+v", i, sess)
		}
	}
	if apiCalls.Load() != 1 {
		t.Fatalf("expected 1 OpenWA call and 1 Redis cache hit for CONNECTED, got %d calls", apiCalls.Load())
	}
}

func TestOpenWAService_EnsureWebhook_IncludesMessageSentAndRunsOnce(t *testing.T) {
	const tenantID = "tenant-wh-sync"
	const uuid = "uuid-wh-sync"
	t.Setenv("OPENWA_WEBHOOK_URL", "http://localhost:8086/api/v1/webhooks/openwa")
	t.Setenv("OPENWA_WEBHOOK_SECRET", "")

	var putCalls atomic.Int32
	var receivedBody string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch {
		case r.URL.Path == "/api/sessions":
			_, _ = w.Write([]byte(`[{"id":"` + uuid + `","name":"` + tenantID + `","status":"ready"}]`))
		case r.URL.Path == "/api/sessions/"+uuid+"/webhooks" && r.Method == http.MethodGet:
			_, _ = w.Write([]byte(`[{"id":"wh-1","url":"http://localhost:8086/api/v1/webhooks/openwa","events":["message.received","session.status","session.authenticated"]}]`))
		case r.URL.Path == "/api/sessions/"+uuid+"/webhooks/wh-1" && r.Method == http.MethodPut:
			b, _ := io.ReadAll(r.Body)
			receivedBody = string(b)
			putCalls.Add(1)
			_, _ = w.Write([]byte(`{}`)) // sem id — ainda deve marcar sincronizado
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	cl, err := clients.NewOpenWAClient(clients.OpenWAConfig{APIKey: "k", BaseURL: srv.URL, Timeout: 2 * time.Second})
	if err != nil {
		t.Fatalf("NewOpenWAClient: %v", err)
	}
	svc := NewOpenWAService(OpenWAServiceConfig{Client: cl})
	svc.EnsureWebhook(context.Background(), tenantID)
	svc.EnsureWebhook(context.Background(), tenantID)

	if putCalls.Load() != 1 {
		t.Fatalf("expected exactly 1 PUT webhook sync even with empty response id, got %d", putCalls.Load())
	}
	if !strings.Contains(receivedBody, `"message.sent"`) {
		t.Fatalf("expected message.sent in webhook events, got %s", receivedBody)
	}
}
