package proxy

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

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
