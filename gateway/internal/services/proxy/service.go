package proxy

import (
	"context"
	"errors"
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	pkgmw "github.com/oginoino/toca/pkg/middleware"
)

type Service struct {
	standardTransport  *http.Transport
	streamingTransport *http.Transport
	proxiesMu          sync.RWMutex
	proxies            map[string]gin.HandlerFunc
}

func newTransport(responseHeaderTimeout time.Duration) *http.Transport {
	return &http.Transport{
		DialContext: (&net.Dialer{
			Timeout:   5 * time.Second,
			KeepAlive: 30 * time.Second,
		}).DialContext,
		MaxIdleConns:          100,
		MaxIdleConnsPerHost:   20,
		ResponseHeaderTimeout: responseHeaderTimeout,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   10 * time.Second,
	}
}

func New() *Service {
	return &Service{
		standardTransport:  newTransport(30 * time.Second),
		streamingTransport: newTransport(2 * time.Minute),
		proxies:            make(map[string]gin.HandlerFunc),
	}
}

func (s *Service) getOrCreateProxy(target string, streaming bool) gin.HandlerFunc {
	cacheKey := target
	if streaming {
		cacheKey = "stream:" + target
	}
	if s != nil {
		s.proxiesMu.RLock()
		if h, ok := s.proxies[cacheKey]; ok {
			s.proxiesMu.RUnlock()
			return h
		}
		s.proxiesMu.RUnlock()
	}

	targetURL, err := url.Parse(target)
	if err != nil {
		log.Fatalf("Error parsing target URL %s: %v", target, err)
	}

	proxy := httputil.NewSingleHostReverseProxy(targetURL)
	if streaming {
		if s != nil && s.streamingTransport != nil {
			proxy.Transport = s.streamingTransport
		} else {
			proxy.Transport = newTransport(2 * time.Minute)
		}
		proxy.FlushInterval = -1
	} else {
		if s != nil && s.standardTransport != nil {
			proxy.Transport = s.standardTransport
		} else {
			proxy.Transport = newTransport(30 * time.Second)
		}
	}
	proxy.ErrorHandler = reverseProxyErrorHandler(targetURL)
	proxy.ModifyResponse = stripUpstreamCORS

	handler := func(c *gin.Context) {
		if host := strings.TrimSpace(c.Request.Host); host != "" {
			c.Request.Header.Set("X-Forwarded-Host", host)
		}
		sanitizeForwardedChain(c)
		sanitizeSpoofableInternalHeaders(c)

		if !streaming && strings.EqualFold(c.GetHeader("Upgrade"), "websocket") {
			c.Request.Header.Set("Connection", "Upgrade")
			c.Request.Header.Set("Upgrade", "websocket")
		}

		serveHTTP(proxy, c)
	}

	if s != nil {
		s.proxiesMu.Lock()
		if s.proxies == nil {
			s.proxies = make(map[string]gin.HandlerFunc)
		}
		s.proxies[cacheKey] = handler
		s.proxiesMu.Unlock()
	}
	return handler
}

func (s *Service) ReverseProxy(target string) gin.HandlerFunc {
	return s.getOrCreateProxy(target, false)
}

func (s *Service) StreamingReverseProxy(target string) gin.HandlerFunc {
	return s.getOrCreateProxy(target, true)
}

// sanitizeForwardedChain (achado A16 da revisão de permissões de 2026-09-19)
// reconstrói a cadeia de encaminhamento antes de entregar a requisição ao
// serviço interno.
//
// O `httputil.ReverseProxy` do net/http ACRESCENTA o par TCP ao
// `X-Forwarded-For` recebido — ele não substitui um valor forjado pelo cliente.
// Como o gin, por padrão, confia em todos os proxies, o serviço interno acabava
// resolvendo `c.ClientIP()` a partir do primeiro item da lista, que é
// exatamente o que o cliente enviou. Aqui apagamos `X-Forwarded-For`,
// `X-Real-IP` e `Forwarded` do cliente e escrevemos a identidade resolvida pela
// política de proxies confiáveis (pkg/middleware.ApplyTrustedProxies); o
// ReverseProxy então acrescenta o próprio par TCP, formando
// "<cliente real>, <gateway>" — que qualquer serviço atrás do gateway resolve
// corretamente, com ou sem TRUSTED_PROXIES configurado.
func sanitizeForwardedChain(c *gin.Context) {
	// A resolução PRECISA acontecer antes da limpeza: `c.ClientIP()` é quem lê
	// o X-Forwarded-For que o proxy confiável acrescentou.
	clientIP := c.ClientIP()

	c.Request.Header.Del("Forwarded")
	c.Request.Header.Del("X-Real-IP")
	c.Request.Header.Del("X-Forwarded-For")

	if clientIP != "" {
		c.Request.Header.Set("X-Forwarded-For", clientIP)
	}
}

// sanitizeSpoofableInternalHeaders garante que nenhum cliente da borda pública
// consiga injetar credenciais/identidades internas de serviço-a-serviço via
// headers HTTP ao passar pelo proxy reverso do gateway.
func sanitizeSpoofableInternalHeaders(c *gin.Context) {
	c.Request.Header.Del("X-Internal-Key")
	c.Request.Header.Del("X-Tenant-Id")
}

// stripUpstreamCORS remove os headers CORS que o serviço interno também
// adiciona. O gateway é a única borda CORS: repassar os dois conjuntos faz o
// browser rejeitar `Access-Control-Allow-Origin` com valores duplicados.
// O middleware CORS do gateway, executado antes do proxy, recoloca os headers
// corretos na resposta final.
func stripUpstreamCORS(resp *http.Response) error {
	for key := range resp.Header {
		if strings.HasPrefix(http.CanonicalHeaderKey(key), "Access-Control-") {
			resp.Header.Del(key)
		}
	}
	return nil
}

func reverseProxyErrorHandler(targetURL *url.URL) func(http.ResponseWriter, *http.Request, error) {
	return func(w http.ResponseWriter, r *http.Request, err error) {
		// When the browser disconnected or deliberately cancelled the request,
		// there is no client left to receive an error response. Writing a
		// synthetic 502 only pollutes access logs and may race a closed socket.
		if errors.Is(r.Context().Err(), context.Canceled) {
			log.Printf("Reverse proxy request canceled target=%s method=%s path=%s request_id=%s err=%v", targetURL.String(), r.Method, pkgmw.RedactSensitivePath(r.URL.Path, ""), r.Header.Get("X-Request-ID"), err)
			return
		}

		status := http.StatusBadGateway
		message := "Bad Gateway"
		if isProxyTimeout(r, err) {
			status = http.StatusGatewayTimeout
			message = "Gateway Timeout"
		}

		log.Printf("Reverse proxy error target=%s method=%s path=%s request_id=%s status=%d err=%v", targetURL.String(), r.Method, pkgmw.RedactSensitivePath(r.URL.Path, ""), r.Header.Get("X-Request-ID"), status, err)
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(status)
		_, _ = w.Write([]byte(`{"success":false,"message":"` + message + `","statusCode":` + strconv.Itoa(status) + `,"data":null}`))
	}
}

func isProxyTimeout(r *http.Request, err error) bool {
	if errors.Is(r.Context().Err(), context.DeadlineExceeded) || errors.Is(err, context.DeadlineExceeded) {
		return true
	}
	var netErr net.Error
	return errors.As(err, &netErr) && netErr.Timeout()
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
