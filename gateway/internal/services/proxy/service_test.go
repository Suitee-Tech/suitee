package proxy

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

func TestReverseProxyErrorHandler_ClassifiesFailures(t *testing.T) {
	target, err := url.Parse("http://toca-financial:8083")
	if err != nil {
		t.Fatalf("parse target URL: %v", err)
	}
	handler := reverseProxyErrorHandler(target)

	tests := []struct {
		name       string
		requestCtx context.Context
		err        error
		wantStatus int
	}{
		{
			name:       "deadline exceeded",
			requestCtx: context.Background(),
			err:        context.DeadlineExceeded,
			wantStatus: http.StatusGatewayTimeout,
		},
		{
			name:       "transport timeout",
			requestCtx: context.Background(),
			err:        proxyTimeoutError{},
			wantStatus: http.StatusGatewayTimeout,
		},
		{
			name:       "connection failure",
			requestCtx: context.Background(),
			err:        fmt.Errorf("dial tcp: connection refused"),
			wantStatus: http.StatusBadGateway,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, "/api/v1/transactions", nil).WithContext(tt.requestCtx)
			writer := newResponseWriteTracker()

			handler(writer, req, tt.err)

			if writer.status != tt.wantStatus {
				t.Fatalf("status: want %d, got %d", tt.wantStatus, writer.status)
			}
			if got := writer.Header().Get("Content-Type"); got != "application/json; charset=utf-8" {
				t.Fatalf("content type: %q", got)
			}
			if body := writer.body.String(); !strings.Contains(body, fmt.Sprintf(`"statusCode":%d`, tt.wantStatus)) {
				t.Fatalf("body does not contain status %d: %q", tt.wantStatus, body)
			}
		})
	}
}

func TestReverseProxyErrorHandler_RequestDeadlineReturnsGatewayTimeout(t *testing.T) {
	target, _ := url.Parse("http://toca-financial:8083")
	handler := reverseProxyErrorHandler(target)
	ctx, cancel := context.WithDeadline(context.Background(), time.Now().Add(-time.Second))
	defer cancel()

	req := httptest.NewRequest(http.MethodGet, "/api/v1/charges", nil).WithContext(ctx)
	writer := newResponseWriteTracker()
	handler(writer, req, fmt.Errorf("upstream stopped"))

	if writer.status != http.StatusGatewayTimeout {
		t.Fatalf("status: want %d, got %d", http.StatusGatewayTimeout, writer.status)
	}
}

func TestReverseProxyErrorHandler_ClientCancellationWritesNothing(t *testing.T) {
	target, _ := url.Parse("http://toca-financial:8083")
	handler := reverseProxyErrorHandler(target)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	req := httptest.NewRequest(http.MethodGet, "/api/v1/commissions", nil).WithContext(ctx)
	writer := newResponseWriteTracker()
	handler(writer, req, context.Canceled)

	if writer.status != 0 {
		t.Fatalf("canceled request wrote status %d", writer.status)
	}
	if writer.body.Len() != 0 {
		t.Fatalf("canceled request wrote body %q", writer.body.String())
	}
}

func TestStreamingReverseProxy_TruncatedUpstreamDoesNotPanic(t *testing.T) {
	gin.SetMode(gin.TestMode)

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hijacker, ok := w.(http.Hijacker)
		if !ok {
			t.Fatal("upstream response writer does not support hijacking")
		}

		conn, rw, err := hijacker.Hijack()
		if err != nil {
			t.Fatalf("hijack upstream connection: %v", err)
		}
		defer conn.Close()

		// Declare a body larger than the bytes actually sent. The abrupt close
		// makes ReverseProxy's response copier return unexpected EOF after the
		// SSE response has already started.
		_, _ = fmt.Fprint(rw, "HTTP/1.1 200 OK\r\n")
		_, _ = fmt.Fprint(rw, "Content-Type: text/event-stream\r\n")
		_, _ = fmt.Fprint(rw, "Content-Length: 128\r\n")
		_, _ = fmt.Fprint(rw, "\r\n")
		_, _ = fmt.Fprint(rw, "data: partial\n\n")
		_ = rw.Flush()
	}))
	defer upstream.Close()

	router := gin.New()
	router.GET("/api/v1/ai/chat", New().StreamingReverseProxy(upstream.URL))

	req := httptest.NewRequest(http.MethodGet, "/api/v1/ai/chat", nil)
	// ReverseProxy emits http.ErrAbortHandler for body-copy failures only
	// when it is running under an HTTP server. Reproduce that production
	// context while invoking Gin directly so the test can observe the panic.
	ctx := context.WithValue(req.Context(), http.ServerContextKey, &http.Server{})
	req = req.WithContext(ctx)
	recorder := &closeNotifyRecorder{
		ResponseRecorder: httptest.NewRecorder(),
		closed:           make(chan bool),
	}

	recovered := serveHTTPAndCapturePanic(router, recorder, req)
	if recovered != nil {
		t.Fatalf("streaming proxy leaked a panic: %v", recovered)
	}
	if got := recorder.Code; got != http.StatusOK {
		t.Fatalf("status: want %d, got %d", http.StatusOK, got)
	}
	if got := recorder.Body.String(); !strings.Contains(got, "data: partial") {
		t.Fatalf("partial SSE payload was not forwarded: %q", got)
	}
}

func serveHTTPAndCapturePanic(handler http.Handler, recorder http.ResponseWriter, req *http.Request) (recovered any) {
	defer func() {
		recovered = recover()
	}()
	handler.ServeHTTP(recorder, req)
	return nil
}

type closeNotifyRecorder struct {
	*httptest.ResponseRecorder
	closed chan bool
}

// Gin's response writer still supports the deprecated CloseNotifier contract,
// so the direct ServeHTTP fixture needs to provide it just like net/http does.
func (r *closeNotifyRecorder) CloseNotify() <-chan bool {
	return r.closed
}

type proxyTimeoutError struct{}

func (proxyTimeoutError) Error() string   { return "upstream timeout" }
func (proxyTimeoutError) Timeout() bool   { return true }
func (proxyTimeoutError) Temporary() bool { return true }

type responseWriteTracker struct {
	header http.Header
	status int
	body   strings.Builder
}

func newResponseWriteTracker() *responseWriteTracker {
	return &responseWriteTracker{header: make(http.Header)}
}

func (w *responseWriteTracker) Header() http.Header {
	return w.header
}

func (w *responseWriteTracker) WriteHeader(statusCode int) {
	w.status = statusCode
}

func (w *responseWriteTracker) Write(p []byte) (int, error) {
	if w.status == 0 {
		w.status = http.StatusOK
	}
	return w.body.Write(p)
}
