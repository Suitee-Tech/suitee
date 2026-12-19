// Package clients — OpenWAClient é o adapter HTTP direto para a API REST
// do OpenWA (https://github.com/rmyndharis/OpenWA) para conversação e
// notificações WhatsApp multi-tenant (sessão por tenant via QR Code).
//
// Arquitetura multi-tenant:
//
//	sessionID = tenantID (mapeamento 1:1 deliberado)
//	OPENWA_API_KEY é compartilhado da plataforma (secret do infraestrutura)
//	Isolamento de tenant é por sessionId — a sessão é do número do tenant
//
// Configuração via env:
//   - OPENWA_BASE_URL   (obrigatório para habilitar o canal, ex.: http://openwa:2785)
//   - OPENWA_API_KEY    (obrigatório quando BASE_URL está configurado)
//   - OPENWA_TIMEOUT_SECONDS (default 15)
//
// Quando OPENWA_BASE_URL está vazio, NewOpenWAClientFromEnv retorna
// ErrOpenWANotConfigured — sinal para caller fazer fallback silencioso.

package clients

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"os"
	"path"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Sentinel errors — handlers usam errors.Is para decidir o log level e
// se devem tentar retry ou notificar operação.
var (
	// ErrOpenWANotConfigured: OPENWA_BASE_URL/API_KEY não configurados.
	// Canal simplesmente inativo — não é erro de runtime.
	ErrOpenWANotConfigured = errors.New("openwa not configured (missing OPENWA_BASE_URL or OPENWA_API_KEY)")

	// ErrOpenWASessionNotFound: sessão do tenant não existe no OpenWA.
	// Tenant precisa escanear QR para iniciar sessão.
	ErrOpenWASessionNotFound = errors.New("openwa session not found — tenant must scan QR code")

	// ErrOpenWASessionNotReady: sessão existe mas não está conectada
	// (pode estar inicializando, desconectada ou aguardando QR).
	ErrOpenWASessionNotReady = errors.New("openwa session not ready")

	// ErrOpenWAInvalidRecipient: número do destinatário em formato inválido.
	ErrOpenWAInvalidRecipient = errors.New("invalid openwa recipient phone")

	// ErrOpenWAAPIError: erro genérico da API OpenWA.
	ErrOpenWAAPIError = errors.New("openwa api error")
)

// B1: constantes nomeadas para o timeout estendido do /start (Chromium init).
// O engine WhatsApp Web.js com Chromium demora tipicamente 20-40s.
const (
	// openWAStartTimeout — timeout mínimo absoluto para /start.
	openWAStartTimeout = 45 * time.Second
	// openWAStartTimeoutMultiplier — fator aplicado ao timeout base do client.
	openWAStartTimeoutMultiplier = 3
)

// OpenWAClient encapsula a comunicação com a API REST do OpenWA.
// Stateless — pode ser compartilhado entre goroutines.
type OpenWAClient struct {
	apiKey      string
	baseURL     string
	httpClient  *http.Client
	startClient *http.Client // timeout maior para /start (Chromium demora ~20-30s)

	// Fix S5: cache de UUID de sessão para evitar 2 round-trips HTTP por Send().
	// sessionName (tenantID) → cachedSessionUUID{uuid, expiresAt}
	// sync.Map é thread-safe sem lock explícito — adequado para muitos leitores.
	sessionUUIDCache sync.Map
}

// cachedSessionUUID é a entrada no cache de UUID de sessão.
type cachedSessionUUID struct {
	uuid      string
	expiresAt time.Time
}

// openWASessionUUIDCacheTTL — tempo de vida do UUID cacheado.
// Curto o suficiente para detectar recriação de sessão (ex: após DeleteSession),
// longo o suficiente para reduzir RTTs no fluxo de envio em alta frequência.
const openWASessionUUIDCacheTTL = 5 * time.Minute

// OpenWAConfig — parâmetros do construtor. Permite injeção para testes.
type OpenWAConfig struct {
	APIKey     string
	BaseURL    string
	Timeout    time.Duration
	HTTPClient *http.Client // quando não nil, substitui o client criado internamente
}

// OpenWASendResult resume o resultado de um envio bem-sucedido.
type OpenWASendResult struct {
	MessageID string // id retornado pelo OpenWA para correlação
	SessionID string // sessionId usado no envio (= tenantID)
	To        string // número normalizado "55119....@s.whatsapp.net"
}

// OpenWASessionStatus representa o estado de uma sessão por tenant.
// Mapeado dos status internos do OpenWA para valores canônicos usados pelo sistema.
//
// Status internos do OpenWA (session.entity.ts):
//
//	created → initializing → qr_ready → authenticating → ready
//	disconnected | failed | action_required
type OpenWASessionStatus string

const (
	OpenWASessionStatusConnected    OpenWASessionStatus = "CONNECTED"
	OpenWASessionStatusDisconnected OpenWASessionStatus = "DISCONNECTED"
	OpenWASessionStatusInitializing OpenWASessionStatus = "LOADING"
	OpenWASessionStatusQRRequired   OpenWASessionStatus = "QR_REQUIRED"
)

// NormalizeSessionStatus converte o status interno do OpenWA (ou status já
// canônico em qualquer casing) para o enum canônico usado na plataforma.
func NormalizeSessionStatus(raw string) OpenWASessionStatus {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "ready", "connected":
		return OpenWASessionStatusConnected
	case "qr_ready", "qr_required", "qr":
		return OpenWASessionStatusQRRequired
	case "created", "initializing", "authenticating", "action_required", "loading", "starting":
		return OpenWASessionStatusInitializing
	default:
		// disconnected, failed, ou qualquer outro desconhecido
		return OpenWASessionStatusDisconnected
	}
}

// openWAStatusToCanonical preserva compatibilidade interna com chamadas no pacote.
func openWAStatusToCanonical(raw string) OpenWASessionStatus {
	return NormalizeSessionStatus(raw)
}

// OpenWASession resume a sessão de um tenant no OpenWA.
type OpenWASession struct {
	SessionID    string              `json:"session_id"`              // "name" da sessão = tenantID
	InternalUUID string              `json:"internal_uuid,omitempty"` // "id" interno do OpenWA (UUID gerado pelo OpenWA)
	Status       OpenWASessionStatus `json:"status"`
	QRCode       string              `json:"qr_code,omitempty"`    // base64 PNG quando status = QR_REQUIRED
	Phone        string              `json:"phone,omitempty"`       // número conectado (ex.: "5511999990000")
	PushName     string              `json:"push_name,omitempty"`   // nome do perfil WhatsApp
	ConnectedAt    *time.Time        `json:"connected_at,omitempty"`    // timestamp da última conexão bem-sucedida
	DisconnectedAt *time.Time        `json:"disconnected_at,omitempty"` // timestamp da última desconexão
	UpdatedAt      *time.Time        `json:"updated_at,omitempty"`      // última atualização da sessão no DB
}

// NewOpenWAClient — construtor explícito para testes e injeção.
func NewOpenWAClient(cfg OpenWAConfig) (*OpenWAClient, error) {
	if strings.TrimSpace(cfg.APIKey) == "" || strings.TrimSpace(cfg.BaseURL) == "" {
		return nil, ErrOpenWANotConfigured
	}
	timeout := cfg.Timeout
	if timeout <= 0 {
		timeout = 8 * time.Second
	}
	httpCl := cfg.HTTPClient
	if httpCl == nil {
		httpCl = &http.Client{Timeout: timeout}
	} else if httpCl.Timeout <= 0 {
		cloned := *httpCl
		cloned.Timeout = timeout
		httpCl = &cloned
	}
	// Cliente com timeout estendido para o /start (OpenWA demora para iniciar
	// o engine WhatsApp Web.js com Chromium — normalmente 20-40s).
	// B1: constantes nomeadas em vez de magic numbers hardcoded.
	startTimeout := timeout * openWAStartTimeoutMultiplier
	if startTimeout < openWAStartTimeout {
		startTimeout = openWAStartTimeout
	}
	startCl := &http.Client{Timeout: startTimeout}

	return &OpenWAClient{
		apiKey:      cfg.APIKey,
		baseURL:     strings.TrimRight(cfg.BaseURL, "/"),
		httpClient:  httpCl,
		startClient: startCl,
	}, nil
}

// NewOpenWAClientFromEnv lê as env vars OPENWA_BASE_URL e OPENWA_API_KEY.
// Retorna (nil, ErrOpenWANotConfigured) quando o ambiente não tem OpenWA
// configurado — sinal legítimo para o caller desabilitar o canal.
func NewOpenWAClientFromEnv() (*OpenWAClient, error) {
	timeoutSec := 8
	if v := os.Getenv("OPENWA_TIMEOUT_SECONDS"); v != "" {
		if parsed, err := strconv.Atoi(v); err == nil && parsed > 0 {
			timeoutSec = parsed
		}
	}
	return NewOpenWAClient(OpenWAConfig{
		APIKey:  os.Getenv("OPENWA_API_KEY"),
		BaseURL: os.Getenv("OPENWA_BASE_URL"),
		Timeout: time.Duration(timeoutSec) * time.Second,
	})
}

// BaseURL retorna a URL base armazenada no client (B2).
// Permite que camadas superiores (ex: OpenWAService) evitem re-ler a env var.
func (c *OpenWAClient) BaseURL() string {
	return c.baseURL
}

// SendText envia uma mensagem de texto simples via OpenWA.
//
// sessionID = tenantID do chamador (mapeamento 1:1 multi-tenant).
// to = número do destinatário; aceita tanto "+5511999990000" quanto
//
//	"5511999990000@s.whatsapp.net" — a normalização é feita aqui.
func (c *OpenWAClient) SendText(ctx context.Context, sessionID, to, text string) (*OpenWASendResult, error) {
	if strings.TrimSpace(text) == "" {
		return nil, fmt.Errorf("%w: empty text body", ErrOpenWAAPIError)
	}
	waID := normalizeToWhatsAppID(to)
	if waID == "" {
		return nil, fmt.Errorf("%w: %q", ErrOpenWAInvalidRecipient, to)
	}

	payload := map[string]any{
		"chatId": waID,
		"text":   text,
	}
	return c.postSend(ctx, sessionID, waID, payload)
}

// OpenWAMediaRequest representa os parâmetros aceitos pelo SendMediaMessageDto do
// OpenWA: envio por url http(s) ou por payload base64 com mimetype explícito.
type OpenWAMediaRequest struct {
	Mimetype string
	Filename string
	Caption  string
	URL      string
	Base64   string
}

// SendMedia envia mídia a partir de URL pública usando os endpoints reais do OpenWA.
func (c *OpenWAClient) SendMedia(ctx context.Context, sessionID, to, mediaURL, caption string) (*OpenWASendResult, error) {
	return c.SendMediaWithOptions(ctx, sessionID, to, OpenWAMediaRequest{
		Mimetype: inferMediaMimetype("", mediaURL),
		Filename: path.Base(strings.SplitN(mediaURL, "?", 2)[0]),
		Caption:  caption,
		URL:      mediaURL,
	})
}

// SendMediaWithOptions envia imagem, vídeo, áudio ou documento conforme o
// SendMediaMessageDto real do OpenWA (/messages/send-{image,video,audio,document}).
func (c *OpenWAClient) SendMediaWithOptions(ctx context.Context, sessionID, to string, req OpenWAMediaRequest) (*OpenWASendResult, error) {
	waID := normalizeToWhatsAppID(to)
	if waID == "" {
		return nil, fmt.Errorf("%w: %q", ErrOpenWAInvalidRecipient, to)
	}
	hasURL := strings.TrimSpace(req.URL) != ""
	hasBase64 := strings.TrimSpace(req.Base64) != ""
	if !hasURL && !hasBase64 {
		return nil, fmt.Errorf("%w: media url or base64 is required", ErrOpenWAAPIError)
	}

	mimeType := strings.TrimSpace(req.Mimetype)
	if idx := strings.Index(mimeType, ";"); idx >= 0 {
		mimeType = strings.TrimSpace(mimeType[:idx])
	}
	if mimeType == "" {
		mimeType = inferMediaMimetype(req.Filename, req.URL)
	}
	if hasBase64 && mimeType == "" {
		mimeType = "application/octet-stream"
	}

	actionPath := mediaEndpointForMime(mimeType)
	payload := map[string]any{
		"chatId": waID,
	}
	if hasBase64 {
		payload["base64"] = strings.TrimSpace(req.Base64)
	} else {
		payload["url"] = strings.TrimSpace(req.URL)
	}
	if mimeType != "" {
		payload["mimetype"] = mimeType
	}
	if fn := strings.TrimSpace(req.Filename); fn != "" && fn != "." && fn != "/" {
		payload["filename"] = fn
	}
	if capText := strings.TrimSpace(req.Caption); capText != "" && actionPath != "send-audio" {
		payload["caption"] = capText
	}
	return c.postSendPath(ctx, sessionID, actionPath, waID, payload)
}

func mediaEndpointForMime(mimeType string) string {
	lower := strings.ToLower(strings.TrimSpace(mimeType))
	switch {
	case strings.HasPrefix(lower, "image/"):
		return "send-image"
	case strings.HasPrefix(lower, "video/"):
		return "send-video"
	case strings.HasPrefix(lower, "audio/"):
		return "send-audio"
	default:
		return "send-document"
	}
}

func inferMediaMimetype(filename, mediaURL string) string {
	for _, candidate := range []string{filename, strings.SplitN(mediaURL, "?", 2)[0]} {
		ext := strings.ToLower(path.Ext(strings.TrimSpace(candidate)))
		if ext == "" {
			continue
		}
		if detected := mime.TypeByExtension(ext); detected != "" {
			if idx := strings.Index(detected, ";"); idx >= 0 {
				return strings.TrimSpace(detected[:idx])
			}
			return detected
		}
	}
	return ""
}

// GetSessionStatus retorna o status da sessão do tenant no OpenWA.
// Busca por nome (name=tenantID) em GET /api/sessions?name=<id>.
// Retorna ErrOpenWASessionNotFound quando o tenant ainda não criou sessão.
func (c *OpenWAClient) GetSessionStatus(ctx context.Context, sessionID string) (*OpenWASession, error) {
	// Busca por nome (campo único que associa tenantID → sessão OpenWA)
	endpoint := fmt.Sprintf("%s/api/sessions?name=%s&limit=1", c.baseURL, sessionID)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, fmt.Errorf("%w: build request: %s", ErrOpenWAAPIError, err.Error())
	}
	c.applyAuth(req)
	req.Header.Set("Accept", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("%w: http: %s", ErrOpenWAAPIError, err.Error())
	}
	defer resp.Body.Close()
	body, err := readOpenWAResponseBody(resp.Body, maxOpenWAResponseBytes)
	if err != nil {
		return nil, err
	}

	if resp.StatusCode == http.StatusNotFound {
		return nil, ErrOpenWASessionNotFound
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("%w: status=%d raw=%s", ErrOpenWAAPIError, resp.StatusCode, truncate(string(body), 200))
	}

	// Resposta é um array de sessões (paginado)
	var sessions []struct {
		ID       string `json:"id"`
		Name     string `json:"name"`
		Status   string `json:"status"`
		Phone    string `json:"phone,omitempty"`
		PushName string `json:"pushName,omitempty"`
	}
	if err := json.Unmarshal(body, &sessions); err != nil {
		return nil, fmt.Errorf("%w: decode response: %s raw=%s", ErrOpenWAAPIError, err.Error(), truncate(string(body), 200))
	}

	// Encontrar sessão com nome exato (filtro server-side pode ser substring)
	for _, s := range sessions {
		if s.Name == sessionID {
			sess := &OpenWASession{
				SessionID:    s.Name, // usamos name como sessionID (tenantID)
				InternalUUID: s.ID,   // UUID interno do OpenWA para lookup de webhooks
				Status:       openWAStatusToCanonical(s.Status),
				Phone:        s.Phone,
				PushName:     s.PushName,
			}
			// Se status é qr_ready, buscar o QR code separadamente
			if sess.Status == OpenWASessionStatusQRRequired {
				sess.QRCode = c.fetchQRCode(ctx, s.ID)
			}
			return sess, nil
		}
	}

	// Sessão não encontrada (array vazio ou nome não coincide)
	return nil, ErrOpenWASessionNotFound
}

// fetchQRCode busca o QR code de uma sessão em GET /api/sessions/:id/qr.
// Retorna string vazia em caso de erro (QR pode não estar pronto ainda).
func (c *OpenWAClient) fetchQRCode(ctx context.Context, sessionUUID string) string {
	endpoint := fmt.Sprintf("%s/api/sessions/%s/qr", c.baseURL, sessionUUID)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return ""
	}
	c.applyAuth(req)
	req.Header.Set("Accept", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil || resp.StatusCode != http.StatusOK {
		if resp != nil {
			resp.Body.Close()
		}
		return ""
	}
	defer resp.Body.Close()
	body, err := readOpenWAResponseBody(resp.Body, maxOpenWAResponseBytes)
	if err != nil {
		return ""
	}

	var result struct {
		QRCode string `json:"qrCode"` // OpenWA retorna camelCase, pode vir com prefixo data URI
	}
	if err := json.Unmarshal(body, &result); err != nil {
		return ""
	}
	// Remover prefixo data URI se presente — o frontend concatena o prefixo manualmente
	qr := result.QRCode
	if idx := strings.Index(qr, "base64,"); idx >= 0 {
		qr = qr[idx+len("base64,"):]
	}
	return qr
}

// CreateSession inicia (ou reconecta) a sessão do tenant no OpenWA.
// A resposta pode vir com status QR_REQUIRED — o caller deve exibir o QRCode
// para o tenant escanear. Idempotente: se a sessão já está conectada ou já tem
// QR ativo, retorna o estado atual sem reiniciar o socket.
func (c *OpenWAClient) CreateSession(ctx context.Context, sessionID string) (*OpenWASession, error) {
	// 1. Verificar se já existe uma sessão com esse nome
	existing, err := c.GetSessionStatus(ctx, sessionID)
	if err == nil {
		if existing.Status == OpenWASessionStatusConnected {
			return existing, nil
		}
		if existing.Status == OpenWASessionStatusQRRequired && existing.QRCode != "" {
			return existing, nil
		}
		if existing.Status == OpenWASessionStatusInitializing {
			return c.waitForQRReady(ctx, sessionID, existing)
		}
		// Sessão parada/desconectada ou qr_ready sem código — iniciar
		return c.startExistingSession(ctx, sessionID)
	}
	if !errors.Is(err, ErrOpenWASessionNotFound) {
		return nil, err
	}

	// 2. Criar nova sessão
	endpoint := fmt.Sprintf("%s/api/sessions", c.baseURL)
	payload := map[string]any{"name": sessionID} // OpenWA usa "name", não "session_id"
	body, err := json.Marshal(payload)
	if err != nil {
		return nil, fmt.Errorf("%w: marshal: %s", ErrOpenWAAPIError, err.Error())
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return nil, fmt.Errorf("%w: build request: %s", ErrOpenWAAPIError, err.Error())
	}
	c.applyAuth(req)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("%w: http: %s", ErrOpenWAAPIError, err.Error())
	}
	defer resp.Body.Close()
	respBody, err := readOpenWAResponseBody(resp.Body, maxOpenWAResponseBytes)
	if err != nil {
		return nil, err
	}

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("%w: status=%d raw=%s", ErrOpenWAAPIError, resp.StatusCode, truncate(string(respBody), 200))
	}

	var result struct {
		ID     string `json:"id"`
		Name   string `json:"name"`
		Status string `json:"status"`
	}
	if err := json.Unmarshal(respBody, &result); err != nil {
		return nil, fmt.Errorf("%w: decode response: %s", ErrOpenWAAPIError, err.Error())
	}

	sess := &OpenWASession{
		SessionID:    result.Name, // usamos name como sessionID (tenantID)
		InternalUUID: result.ID,   // UUID interno do OpenWA para lookup de webhooks
		Status:       openWAStatusToCanonical(result.Status),
	}

	// Sessão criada em estado "created" — precisa ser iniciada explicitamente
	if result.Status == "created" || result.Status == "disconnected" {
		return c.startExistingSession(ctx, sessionID)
	}

	// Se já está em qr_ready, buscar o QR code
	if sess.Status == OpenWASessionStatusQRRequired {
		sess.QRCode = c.fetchQRCode(ctx, result.ID)
		sess.Status = OpenWASessionStatusQRRequired
	} else if sess.Status == OpenWASessionStatusInitializing {
		return c.waitForQRReady(ctx, sessionID, sess)
	}

	return sess, nil
}

// waitForQRReady aguarda brevemente (até ~4s) pela emissão inicial do QR Code
// do Baileys após POST /start, evitando devolver LOADING com qr_code vazio quando
// o QR fica pronto em ~1.5-2s. Respeita o cancelamento de ctx.
func (c *OpenWAClient) waitForQRReady(ctx context.Context, sessionName string, fallback *OpenWASession) (*OpenWASession, error) {
	const (
		pollInterval = 500 * time.Millisecond
		maxWait      = 4 * time.Second
	)
	deadline := time.NewTimer(maxWait)
	defer deadline.Stop()
	ticker := time.NewTicker(pollInterval)
	defer ticker.Stop()

	last := fallback
	for {
		select {
		case <-ctx.Done():
			if last != nil {
				return last, nil
			}
			return nil, ctx.Err()
		case <-deadline.C:
			if last != nil {
				return last, nil
			}
			return c.GetSessionStatus(ctx, sessionName)
		case <-ticker.C:
			current, err := c.GetSessionStatus(ctx, sessionName)
			if err != nil {
				continue
			}
			last = current
			if current.Status == OpenWASessionStatusConnected {
				return current, nil
			}
			if current.Status == OpenWASessionStatusQRRequired && current.QRCode != "" {
				return current, nil
			}
		}
	}
}

// startExistingSession aciona POST /api/sessions/:id/start para uma sessão existente.
// Busca o UUID interno da sessão por nome para usar na rota.
func (c *OpenWAClient) startExistingSession(ctx context.Context, sessionName string) (*OpenWASession, error) {
	// Buscar UUID da sessão pelo nome
	endpoint := fmt.Sprintf("%s/api/sessions?name=%s&limit=1", c.baseURL, sessionName)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, fmt.Errorf("%w: build request: %s", ErrOpenWAAPIError, err.Error())
	}
	c.applyAuth(req)
	req.Header.Set("Accept", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("%w: http: %s", ErrOpenWAAPIError, err.Error())
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("%w: list sessions status=%d raw=%s", ErrOpenWAAPIError, resp.StatusCode, truncate(string(body), 200))
	}

	var sessions []struct {
		ID     string `json:"id"`
		Name   string `json:"name"`
		Status string `json:"status"`
	}
	if err := json.Unmarshal(body, &sessions); err != nil {
		return nil, fmt.Errorf("%w: decode list: %s", ErrOpenWAAPIError, err.Error())
	}

	var uuid string
	for _, s := range sessions {
		if s.Name == sessionName {
			uuid = s.ID
			break
		}
	}
	if uuid == "" {
		return nil, ErrOpenWASessionNotFound
	}

	// POST /api/sessions/:uuid/start
	// Usa startClient com timeout estendido (Chromium demora ~20-40s para iniciar).
	// Usamos context.Background() pois o ctx do request pode ter deadline curto
	// (timeout do gateway), mas o /start do OpenWA é genuinamente lento.
	startURL := fmt.Sprintf("%s/api/sessions/%s/start", c.baseURL, uuid)
	startCtx, startCancel := context.WithTimeout(context.Background(), c.startClient.Timeout)
	defer startCancel()
	startReq, err := http.NewRequestWithContext(startCtx, http.MethodPost, startURL, nil)
	if err != nil {
		return nil, fmt.Errorf("%w: build start request: %s", ErrOpenWAAPIError, err.Error())
	}
	c.applyAuth(startReq)
	startReq.Header.Set("Accept", "application/json")

	startResp, err := c.startClient.Do(startReq)
	if err != nil {
		return nil, fmt.Errorf("%w: http start: %s", ErrOpenWAAPIError, err.Error())
	}
	defer startResp.Body.Close()
	startBody, err := readOpenWAResponseBody(startResp.Body, maxOpenWAResponseBytes)
	if err != nil {
		return nil, err
	}

	if startResp.StatusCode < 200 || startResp.StatusCode >= 300 {
		// 400 "Session is already starting" / "Session is already started" — estado transitório ou QR ativo.
		// Retornar o status atual (aguardando brevemente caso ainda esteja inicializando).
		if startResp.StatusCode == 400 {
			var errBody struct {
				Message string `json:"message"`
			}
			_ = json.Unmarshal(startBody, &errBody)
			lowerMsg := strings.ToLower(errBody.Message)
			if strings.Contains(lowerMsg, "already started") ||
				strings.Contains(lowerMsg, "already starting") ||
				strings.Contains(lowerMsg, "already initializing") {
				current, statusErr := c.GetSessionStatus(ctx, sessionName)
				if statusErr == nil && current.Status == OpenWASessionStatusInitializing {
					return c.waitForQRReady(ctx, sessionName, current)
				}
				return current, statusErr
			}
		}
		return nil, fmt.Errorf("%w: start status=%d raw=%s", ErrOpenWAAPIError, startResp.StatusCode, truncate(string(startBody), 200))
	}

	var result struct {
		ID     string `json:"id"`
		Name   string `json:"name"`
		Status string `json:"status"`
	}
	if err := json.Unmarshal(startBody, &result); err != nil {
		return nil, fmt.Errorf("%w: decode start response: %s", ErrOpenWAAPIError, err.Error())
	}

	sess := &OpenWASession{
		SessionID:    result.Name,
		InternalUUID: result.ID, // UUID interno do OpenWA para lookup de webhooks
		Status:       openWAStatusToCanonical(result.Status),
	}
	if sess.Status == OpenWASessionStatusQRRequired {
		sess.QRCode = c.fetchQRCode(ctx, result.ID)
		sess.Status = OpenWASessionStatusQRRequired
	} else if sess.Status == OpenWASessionStatusInitializing {
		return c.waitForQRReady(ctx, sessionName, sess)
	}
	return sess, nil
}

// RegisterWebhook registra (ou atualiza) o webhook de um tenant no OpenWA.
// Deve ser chamado após CreateSession para que o OpenWA entregue eventos inbound.
// Idempotente: se já existe webhook com a mesma URL, retorna o ID existente.
//
// webhookURL: URL para onde o OpenWA enviará eventos (ex.: http://toca-comm:8086/...)
// secret: segredo HMAC-SHA256 para validação do header X-OpenWA-Signature
// events: lista de eventos a assinar (["message.received", "session.status"])
//
// Retorna (webhookID, error). webhookID pode ser vazio se o OpenWA não retornar ID.
func (c *OpenWAClient) RegisterWebhook(ctx context.Context, sessionID, webhookURL, secret string, events []string) (string, error) {
	uuid, err := c.resolveSessionUUID(ctx, sessionID)
	if err != nil {
		return "", fmt.Errorf("registerWebhook: resolve session uuid: %w", err)
	}

	// Listar webhooks existentes — evitar duplicata na mesma URL, atualizando eventos
	// se algum novo evento (ex.: session.authenticated) tiver sido adicionado.
	listURL := fmt.Sprintf("%s/api/sessions/%s/webhooks", c.baseURL, uuid)
	listReq, _ := http.NewRequestWithContext(ctx, http.MethodGet, listURL, nil)
	c.applyAuth(listReq)
	listReq.Header.Set("Accept", "application/json")
	if listResp, err := c.httpClient.Do(listReq); err == nil {
		listStatus := listResp.StatusCode
		body, readErr := io.ReadAll(io.LimitReader(listResp.Body, 1<<20))
		listResp.Body.Close()
		if listStatus >= 200 && listStatus < 300 && readErr == nil {
			var existing []struct {
				ID     string   `json:"id"`
				URL    string   `json:"url"`
				Events []string `json:"events"`
			}
			if json.Unmarshal(body, &existing) == nil {
				for _, wh := range existing {
					if wh.URL == webhookURL {
						if hasAllWebhookEvents(wh.Events, events) && strings.TrimSpace(secret) == "" {
							return wh.ID, nil
						}
						putPayload := map[string]any{
							"url":    webhookURL,
							"events": events,
							"active": true,
						}
						if secret != "" {
							putPayload["secret"] = secret
						}
						putBody, _ := json.Marshal(putPayload)
						putURL := fmt.Sprintf("%s/api/sessions/%s/webhooks/%s", c.baseURL, uuid, url.PathEscape(wh.ID))
						putReq, reqErr := http.NewRequestWithContext(ctx, http.MethodPut, putURL, bytes.NewReader(putBody))
						if reqErr != nil {
							return "", fmt.Errorf("%w: build update webhook request: %s", ErrOpenWAAPIError, reqErr.Error())
						}
						c.applyAuth(putReq)
						putReq.Header.Set("Content-Type", "application/json")
						putReq.Header.Set("Accept", "application/json")
						putResp, putErr := c.httpClient.Do(putReq)
						if putErr != nil {
							return "", fmt.Errorf("%w: update webhook http: %s", ErrOpenWAAPIError, putErr.Error())
						}
						putRespBody, _ := io.ReadAll(io.LimitReader(putResp.Body, 64<<10))
						putResp.Body.Close()
						if putResp.StatusCode < 200 || putResp.StatusCode >= 300 {
							return "", fmt.Errorf("%w: update webhook status=%d raw=%s", ErrOpenWAAPIError, putResp.StatusCode, truncate(string(putRespBody), 200))
						}
						return wh.ID, nil
					}
				}
			}
		}
	}

	// Registrar webhook
	payload := map[string]any{
		"url":    webhookURL,
		"events": events,
	}
	if secret != "" {
		payload["secret"] = secret
	}
	body, _ := json.Marshal(payload)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, listURL, bytes.NewReader(body))
	if err != nil {
		return "", fmt.Errorf("%w: build request: %s", ErrOpenWAAPIError, err.Error())
	}
	c.applyAuth(req)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return "", fmt.Errorf("%w: http: %s", ErrOpenWAAPIError, err.Error())
	}
	defer resp.Body.Close()
	respBody, err := readOpenWAResponseBody(resp.Body, maxOpenWAResponseBytes)
	if err != nil {
		return "", err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", fmt.Errorf("%w: register webhook status=%d raw=%s", ErrOpenWAAPIError, resp.StatusCode, truncate(string(respBody), 200))
	}
	// Capturar o ID do webhook criado
	var created struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(respBody, &created)
	return created.ID, nil
}

// DeleteSession desconecta e remove a sessão do tenant do OpenWA.
// Busca o UUID interno por nome antes de deletar.
func (c *OpenWAClient) DeleteSession(ctx context.Context, sessionID string) error {	// Buscar UUID da sessão pelo nome (tenantID)
	listURL := fmt.Sprintf("%s/api/sessions?name=%s&limit=1", c.baseURL, sessionID)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, listURL, nil)
	if err != nil {
		return fmt.Errorf("%w: build request: %s", ErrOpenWAAPIError, err.Error())
	}
	c.applyAuth(req)
	req.Header.Set("Accept", "application/json")

	listResp, err := c.httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("%w: http: %s", ErrOpenWAAPIError, err.Error())
	}
	defer listResp.Body.Close()
	listBody, err := readOpenWAResponseBody(listResp.Body, maxOpenWAResponseBytes)
	if err != nil {
		return err
	}

	if listResp.StatusCode == http.StatusNotFound {
		return ErrOpenWASessionNotFound
	}

	var sessions []struct {
		ID   string `json:"id"`
		Name string `json:"name"`
	}
	if err := json.Unmarshal(listBody, &sessions); err != nil {
		return fmt.Errorf("%w: decode list: %s", ErrOpenWAAPIError, err.Error())
	}

	var uuid string
	for _, s := range sessions {
		if s.Name == sessionID {
			uuid = s.ID
			break
		}
	}
	if uuid == "" {
		return ErrOpenWASessionNotFound
	}

	// DELETE /api/sessions/:uuid
	endpoint := fmt.Sprintf("%s/api/sessions/%s", c.baseURL, uuid)
	delReq, err := http.NewRequestWithContext(ctx, http.MethodDelete, endpoint, nil)
	if err != nil {
		return fmt.Errorf("%w: build request: %s", ErrOpenWAAPIError, err.Error())
	}
	c.applyAuth(delReq)

	resp, err := c.httpClient.Do(delReq)
	if err != nil {
		return fmt.Errorf("%w: http: %s", ErrOpenWAAPIError, err.Error())
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusNotFound {
		return ErrOpenWASessionNotFound
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		body, _ := readOpenWAResponseBody(resp.Body, maxOpenWAResponseBytes)
		return fmt.Errorf("%w: status=%d raw=%s", ErrOpenWAAPIError, resp.StatusCode, truncate(string(body), 200))
	}
	// Fix S5: invalidar o UUID cacheado — a sessão foi deletada e um novo
	// UUID será gerado na próxima CreateSession.
	c.sessionUUIDCache.Delete(sessionID)
	return nil
}

// OpenWAContact — metadados de contato retornados pela API OpenWA.
type OpenWAContact struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	ShortName     string `json:"shortName"`
	PushName      string `json:"pushName"`
	VerifiedName  string `json:"verifiedName"`
	Phone         string `json:"phone"`
	IsBusiness    bool   `json:"isBusiness"`
	IsEnterprise  bool   `json:"isEnterprise"`
	IsMyContact   bool   `json:"isMyContact"`
	IsWAContact   bool   `json:"isWAContact"`
	ProfilePicURL string `json:"profilePicUrl"`
}

// GetContact busca metadados enriquecidos de um contato no OpenWA (nome salvo,
// verifiedName de conta comercial, pushName, isBusiness e profilePicUrl).
// Retorna (nil, nil) em 404 para permitir fallback silencioso.
func (c *OpenWAClient) GetContact(ctx context.Context, sessionID, contactID string) (*OpenWAContact, error) {
	trimmed := strings.TrimSpace(contactID)
	if trimmed == "" {
		return nil, nil
	}
	uuid, err := c.resolveSessionUUID(ctx, sessionID)
	if err != nil {
		return nil, err
	}
	endpoint := fmt.Sprintf("%s/api/sessions/%s/contacts/%s", c.baseURL, uuid, url.PathEscape(trimmed))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, fmt.Errorf("%w: build request: %s", ErrOpenWAAPIError, err.Error())
	}
	c.applyAuth(req)
	req.Header.Set("Accept", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("%w: http: %s", ErrOpenWAAPIError, err.Error())
	}
	defer resp.Body.Close()
	body, err := readOpenWAResponseBody(resp.Body, maxOpenWAResponseBytes)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode == http.StatusNotFound {
		return nil, nil
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("%w: get contact status=%d", ErrOpenWAAPIError, resp.StatusCode)
	}
	var wrapped struct {
		Data    *OpenWAContact `json:"data"`
		Contact *OpenWAContact `json:"contact"`
	}
	if err := json.Unmarshal(body, &wrapped); err == nil {
		if wrapped.Contact != nil {
			return wrapped.Contact, nil
		}
		if wrapped.Data != nil {
			return wrapped.Data, nil
		}
	}
	var direct OpenWAContact
	if err := json.Unmarshal(body, &direct); err != nil {
		return nil, fmt.Errorf("%w: decode contact: %s", ErrOpenWAAPIError, err.Error())
	}
	if direct.ID == "" && direct.Name == "" && direct.PushName == "" && direct.VerifiedName == "" && direct.ShortName == "" && direct.ProfilePicURL == "" && !direct.IsBusiness && !direct.IsEnterprise {
		return nil, nil
	}
	return &direct, nil
}

// ResolveContactPhone resolve um contactId (ex.: "@lid") para MSISDN na API OpenWA.
func (c *OpenWAClient) ResolveContactPhone(ctx context.Context, sessionID, contactID string) (string, error) {
	if strings.TrimSpace(contactID) == "" {
		return "", nil
	}
	uuid, err := c.resolveSessionUUID(ctx, sessionID)
	if err != nil {
		return "", err
	}
	endpoint := fmt.Sprintf("%s/api/sessions/%s/contacts/%s/phone", c.baseURL, uuid, url.PathEscape(strings.TrimSpace(contactID)))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return "", fmt.Errorf("%w: build request: %s", ErrOpenWAAPIError, err.Error())
	}
	c.applyAuth(req)
	req.Header.Set("Accept", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return "", fmt.Errorf("%w: http: %s", ErrOpenWAAPIError, err.Error())
	}
	defer resp.Body.Close()
	body, err := readOpenWAResponseBody(resp.Body, maxOpenWAResponseBytes)
	if err != nil {
		return "", err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", fmt.Errorf("%w: resolve phone status=%d", ErrOpenWAAPIError, resp.StatusCode)
	}
	var out struct {
		Phone *string `json:"phone"`
	}
	if err := json.Unmarshal(body, &out); err != nil {
		return "", err
	}
	if out.Phone == nil {
		return "", nil
	}
	return strings.TrimSpace(*out.Phone), nil
}

// FetchMessageMedia busca uma mensagem no OpenWA com inlineMedia=true para baixar
// anexo quando o webhook omitiu inline media (>1MB).
func (c *OpenWAClient) FetchMessageMedia(ctx context.Context, sessionID, chatID, waMessageID string) (data []byte, mimetype string, filename string, err error) {
	if strings.TrimSpace(waMessageID) == "" {
		return nil, "", "", fmt.Errorf("%w: messageId is required", ErrOpenWAAPIError)
	}
	uuid, err := c.resolveSessionUUID(ctx, sessionID)
	if err != nil {
		return nil, "", "", err
	}
	q := url.Values{}
	q.Set("messageId", strings.TrimSpace(waMessageID))
	q.Set("inlineMedia", "true")
	q.Set("limit", "1")
	if strings.TrimSpace(chatID) != "" {
		q.Set("chatId", strings.TrimSpace(chatID))
	}
	endpoint := fmt.Sprintf("%s/api/sessions/%s/messages?%s", c.baseURL, uuid, q.Encode())
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, "", "", fmt.Errorf("%w: build request: %s", ErrOpenWAAPIError, err.Error())
	}
	c.applyAuth(req)
	req.Header.Set("Accept", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, "", "", fmt.Errorf("%w: http: %s", ErrOpenWAAPIError, err.Error())
	}
	defer resp.Body.Close()
	body, err := readOpenWAResponseBody(resp.Body, maxOpenWAMediaEnvelopeBytes)
	if err != nil {
		return nil, "", "", err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, "", "", fmt.Errorf("%w: fetch media status=%d", ErrOpenWAAPIError, resp.StatusCode)
	}

	var envelope struct {
		Messages []struct {
			ID    string `json:"id"`
			Media *struct {
				Data     string `json:"data"`
				Mimetype string `json:"mimetype"`
				Filename string `json:"filename"`
			} `json:"media"`
		} `json:"messages"`
	}
	if err := json.Unmarshal(body, &envelope); err != nil {
		return nil, "", "", err
	}
	for _, m := range envelope.Messages {
		if m.Media != nil && strings.TrimSpace(m.Media.Data) != "" {
			raw, decErr := DecodeBase64Payload(m.Media.Data)
			if decErr != nil {
				return nil, "", "", decErr
			}
			if len(raw) > maxOpenWAMediaDecodedBytes {
				return nil, "", "", fmt.Errorf("%w: decoded media exceeds %d bytes", ErrOpenWAAPIError, maxOpenWAMediaDecodedBytes)
			}
			return raw, strings.TrimSpace(m.Media.Mimetype), strings.TrimSpace(m.Media.Filename), nil
		}
	}
	return nil, "", "", fmt.Errorf("%w: media not returned by OpenWA", ErrOpenWAAPIError)
}

const (
	maxOpenWAResponseBytes      int64 = 2 << 20
	maxOpenWAMediaEnvelopeBytes int64 = 32 << 20
	maxOpenWAMediaDecodedBytes  int   = 25 << 20
)

func readOpenWAResponseBody(r io.Reader, limit int64) ([]byte, error) {
	if r == nil {
		return nil, nil
	}
	b, err := io.ReadAll(io.LimitReader(r, limit+1))
	if err != nil {
		return nil, fmt.Errorf("%w: read body: %s", ErrOpenWAAPIError, err.Error())
	}
	if int64(len(b)) > limit {
		return nil, fmt.Errorf("%w: response body exceeds %d bytes", ErrOpenWAAPIError, limit)
	}
	return b, nil
}

// DecodeBase64Payload decodifica base64 puro ou data URI (data:...;base64,...).
func DecodeBase64Payload(raw string) ([]byte, error) {
	cleaned := strings.TrimSpace(raw)
	if idx := strings.Index(cleaned, "base64,"); idx >= 0 {
		cleaned = cleaned[idx+len("base64,"):]
	}
	cleaned = strings.TrimSpace(cleaned)
	if cleaned == "" {
		return nil, errors.New("empty base64 payload")
	}
	return base64.StdEncoding.DecodeString(cleaned)
}

func hasAllWebhookEvents(existing, required []string) bool {
	if len(required) == 0 {
		return true
	}
	have := make(map[string]bool, len(existing))
	for _, ev := range existing {
		if ev == "*" {
			return true
		}
		have[ev] = true
	}
	for _, req := range required {
		if !have[req] {
			return false
		}
	}
	return true
}

// ─────────────── internals ───────────────

// resolveSessionUUID busca o UUID interno da sessão pelo nome (tenantID).
// Necessário pois a API de envio de mensagens usa o UUID, não o nome.
//
// Fix S5: resultado cacheado em sync.Map com TTL de 5 minutos para eliminar
// o round-trip extra antes de cada Send(). Cache invalidado em DeleteSession.
func (c *OpenWAClient) resolveSessionUUID(ctx context.Context, sessionName string) (string, error) {
	// 1. Verificar cache.
	if v, ok := c.sessionUUIDCache.Load(sessionName); ok {
		if entry, ok := v.(cachedSessionUUID); ok && time.Now().Before(entry.expiresAt) {
			return entry.uuid, nil
		}
		// Expirado — remover para manter o map limpo.
		c.sessionUUIDCache.Delete(sessionName)
	}

	// 2. Cache miss — buscar na API.
	endpoint := fmt.Sprintf("%s/api/sessions?name=%s&limit=1", c.baseURL, sessionName)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return "", fmt.Errorf("%w: build request: %s", ErrOpenWAAPIError, err.Error())
	}
	c.applyAuth(req)
	req.Header.Set("Accept", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return "", fmt.Errorf("%w: http: %s", ErrOpenWAAPIError, err.Error())
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", fmt.Errorf("%w: resolve session uuid status=%d raw=%s", ErrOpenWAAPIError, resp.StatusCode, truncate(string(body), 200))
	}

	var sessions []struct {
		ID   string `json:"id"`
		Name string `json:"name"`
	}
	if err := json.Unmarshal(body, &sessions); err != nil {
		return "", fmt.Errorf("%w: decode: %s", ErrOpenWAAPIError, err.Error())
	}
	for _, s := range sessions {
		if s.Name == sessionName {
			// 3. Armazenar no cache antes de retornar.
			c.sessionUUIDCache.Store(sessionName, cachedSessionUUID{
				uuid:      s.ID,
				expiresAt: time.Now().Add(openWASessionUUIDCacheTTL),
			})
			return s.ID, nil
		}
	}
	return "", ErrOpenWASessionNotFound
}

type openWASendResponse struct {
	MessageID string `json:"messageId"`
	ID        string `json:"id"`
	To        string `json:"to,omitempty"`
}

type openWAErrorResponse struct {
	Error   string `json:"error"`
	Message string `json:"message"`
}

func (c *OpenWAClient) postSend(ctx context.Context, sessionID, waID string, payload map[string]any) (*OpenWASendResult, error) {
	return c.postSendPath(ctx, sessionID, "send-text", waID, payload)
}

func (c *OpenWAClient) postSendPath(ctx context.Context, sessionID, actionPath, waID string, payload map[string]any) (*OpenWASendResult, error) {
	// Resolver o UUID da sessão pelo nome (tenantID = sessionName no OpenWA)
	uuid, err := c.resolveSessionUUID(ctx, sessionID)
	if err != nil {
		return nil, err
	}

	endpoint := fmt.Sprintf("%s/api/sessions/%s/messages/%s", c.baseURL, uuid, actionPath)
	body, err := json.Marshal(payload)
	if err != nil {
		return nil, fmt.Errorf("%w: marshal: %s", ErrOpenWAAPIError, err.Error())
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return nil, fmt.Errorf("%w: build request: %s", ErrOpenWAAPIError, err.Error())
	}
	c.applyAuth(req)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("%w: http: %s", ErrOpenWAAPIError, err.Error())
	}
	defer resp.Body.Close()
	respBody, err := readOpenWAResponseBody(resp.Body, maxOpenWAResponseBytes)
	if err != nil {
		return nil, err
	}

	if resp.StatusCode == http.StatusNotFound {
		return nil, fmt.Errorf("%w: session=%s", ErrOpenWASessionNotFound, sessionID)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		var errResp openWAErrorResponse
		_ = json.Unmarshal(respBody, &errResp)
		return nil, fmt.Errorf("%w: status=%d error=%s message=%s",
			ErrOpenWAAPIError, resp.StatusCode, errResp.Error, errResp.Message)
	}

	var result openWASendResponse
	if err := json.Unmarshal(respBody, &result); err != nil {
		return nil, fmt.Errorf("%w: decode response: %s raw=%s", ErrOpenWAAPIError, err.Error(), truncate(string(respBody), 200))
	}
	msgID := result.MessageID
	if msgID == "" {
		msgID = result.ID
	}
	return &OpenWASendResult{
		MessageID: msgID,
		SessionID: sessionID,
		To:        waID,
	}, nil
}

// applyAuth injeta o X-API-Key em todas as requisições.
func (c *OpenWAClient) applyAuth(req *http.Request) {
	req.Header.Set("X-API-Key", c.apiKey)
}

// normalizeToWhatsAppID converte um número de telefone para o formato
// WhatsApp JID: "5511999990000@c.us".
// Aceita:
//   - "+5511999990000" → "5511999990000@c.us"
//   - "5511999990000"  → "5511999990000@c.us"
//   - "5511999990000@c.us" → inalterado
//   - "5511999990000@s.whatsapp.net" → "5511999990000@c.us" (corrigido)
//
// Retorna "" quando o número não pode ser normalizado.
func normalizeToWhatsAppID(phone string) string {
	phone = strings.TrimSpace(phone)
	if phone == "" {
		return ""
	}
	// Grupos (@g.us) e privacy LIDs (@lid) passam inalterados como JIDs válidos OpenWA.
	if strings.HasSuffix(phone, "@g.us") || strings.HasSuffix(phone, "@lid") {
		return phone
	}
	// Já está no formato @c.us — mantém.
	if strings.HasSuffix(phone, "@c.us") {
		return phone
	}
	// Formato legado @s.whatsapp.net → converter para @c.us
	if strings.HasSuffix(phone, "@s.whatsapp.net") {
		phone = strings.TrimSuffix(phone, "@s.whatsapp.net")
		return phone + "@c.us"
	}
	// Remove prefixo +
	phone = strings.TrimPrefix(phone, "+")
	// Remove caracteres não numéricos (espaços, hifens, parênteses)
	var digits strings.Builder
	for _, r := range phone {
		if r >= '0' && r <= '9' {
			digits.WriteRune(r)
		}
	}
	d := digits.String()
	if len(d) < 10 {
		// Muito curto para ser um número válido (Fix S6: mínimo 10 dígitos
		// para cobrir DDI + DDD + número brasileiro, ex: 5511912345678)
		return ""
	}
	return d + "@c.us"
}

// IsNonDirectWhatsAppJID identifica grupos, newsletters e broadcast/status que
// não representam contatos individuais 1-a-1 para criação de lead.
func IsNonDirectWhatsAppJID(jid string) bool {
	lower := strings.ToLower(strings.TrimSpace(jid))
	return strings.HasSuffix(lower, "@g.us") ||
		strings.HasSuffix(lower, "@newsletter") ||
		strings.HasSuffix(lower, "@broadcast")
}

// ExtractPhoneFromWhatsAppID extrai o número de telefone do JID WhatsApp individual.
// Para JIDs especiais (@g.us, @newsletter, @broadcast, @lid), retorna "" pois não
// contêm MSISDN de telefone utilizável diretamente no CRM.
func ExtractPhoneFromWhatsAppID(jid string) string {
	trimmed := strings.TrimSpace(jid)
	if trimmed == "" || IsNonDirectWhatsAppJID(trimmed) || strings.HasSuffix(strings.ToLower(trimmed), "@lid") {
		return ""
	}
	trimmed = strings.TrimSuffix(trimmed, "@c.us")
	return strings.TrimSuffix(trimmed, "@s.whatsapp.net")
}
