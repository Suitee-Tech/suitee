package proxy

import (
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"time"

	"github.com/gin-gonic/gin"
)

type Service struct{}

func New() *Service {
	return &Service{}
}

func (s *Service) ReverseProxy(target string) gin.HandlerFunc {
	targetURL, err := url.Parse(target)
	if err != nil {
		log.Fatalf("Error parsing target URL %s: %v", target, err)
	}

	proxy := httputil.NewSingleHostReverseProxy(targetURL)
	proxy.Transport = &http.Transport{
		DialContext: (&net.Dialer{
			Timeout:   5 * time.Second,
			KeepAlive: 30 * time.Second,
		}).DialContext,
		ResponseHeaderTimeout: 30 * time.Second,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   10 * time.Second,
	}
	proxy.ErrorHandler = func(w http.ResponseWriter, r *http.Request, e error) {
		log.Printf("Reverse proxy error target=%s method=%s path=%s err=%v", targetURL.String(), r.Method, r.URL.Path, e)
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusBadGateway)
		_, _ = w.Write([]byte(`{"success":false,"message":"Bad Gateway","statusCode":502,"data":null}`))
	}

	return func(c *gin.Context) {
		c.Request.Header.Set("X-Forwarded-Host", c.Request.Header.Get("Host"))

		if c.GetHeader("Upgrade") == "websocket" {
			c.Request.Header.Set("Connection", "Upgrade")
			c.Request.Header.Set("Upgrade", "websocket")
		}

		serveHTTP(proxy, c)
	}
}

func (s *Service) StreamingReverseProxy(target string) gin.HandlerFunc {
	targetURL, err := url.Parse(target)
	if err != nil {
		log.Fatalf("Error parsing target URL %s: %v", target, err)
	}

	proxy := httputil.NewSingleHostReverseProxy(targetURL)
	proxy.Transport = &http.Transport{
		DialContext: (&net.Dialer{
			Timeout:   5 * time.Second,
			KeepAlive: 30 * time.Second,
		}).DialContext,
		ResponseHeaderTimeout: 2 * time.Minute,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   10 * time.Second,
	}
	proxy.FlushInterval = -1
	proxy.ErrorHandler = func(w http.ResponseWriter, r *http.Request, e error) {
		log.Printf("Reverse proxy error target=%s method=%s path=%s err=%v", targetURL.String(), r.Method, r.URL.Path, e)
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusBadGateway)
		_, _ = w.Write([]byte(`{"success":false,"message":"Bad Gateway","statusCode":502,"data":null}`))
	}

	return func(c *gin.Context) {
		c.Request.Header.Set("X-Forwarded-Host", c.Request.Header.Get("Host"))
		serveHTTP(proxy, c)
	}
}

// serveHTTP contains the sentinel panic that net/http's ReverseProxy uses when
// a response body is interrupted after the headers were sent. Client
// disconnects and truncated SSE/download responses are request-scoped
// failures; they must not terminate the gateway process. Any unrelated panic
// is re-thrown so the normal recovery middleware can report it.
func serveHTTP(proxy *httputil.ReverseProxy, c *gin.Context) {
	defer func() {
		if recovered := recover(); recovered != nil && recovered != http.ErrAbortHandler {
			panic(recovered)
		}
	}()

	proxy.ServeHTTP(c.Writer, c.Request)
}
