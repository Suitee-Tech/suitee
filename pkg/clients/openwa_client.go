// Package clients — OpenWAClient é o adapter HTTP direto para a API REST
// do OpenWA (https://github.com/rmyndharis/OpenWA).
//
// Por que OpenWA vs. Meta Cloud API (já existente em whatsapp_business_client.go):
//   - Meta Cloud API (WhatsAppBusinessClient) é o canal outbound corporativo:
//     templates aprovados, fora do período de 24h. Número único da plataforma.
//   - OpenWA (este client) é o canal de CONVERSAÇÃO por sessão: o tenant
//     conecta o próprio número via QR scan. Permite tráfego bidirecional
//     ilimitado na janela de 24h e suporta multi-tenant nativo (sessão por
//     tenant).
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
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"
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

// OpenWAClient encapsula a comunicação com a API REST do OpenWA.
// Stateless — pode ser compartilhado entre goroutines.
type OpenWAClient struct {
	apiKey     string
	baseURL    string
	httpClient *http.Client
}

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
type OpenWASessionStatus string

const (
	OpenWASessionStatusConnected    OpenWASessionStatus = "CONNECTED"
	OpenWASessionStatusDisconnected OpenWASessionStatus = "DISCONNECTED"
	OpenWASessionStatusInitializing OpenWASessionStatus = "INITIALIZING"
	OpenWASessionStatusQRRequired   OpenWASessionStatus = "QR_REQUIRED"
)

// OpenWASession resume a sessão de um tenant no OpenWA.
type OpenWASession struct {
	SessionID string              `json:"session_id"`
	Status    OpenWASessionStatus `json:"status"`
	QRCode    string              `json:"qr_code,omitempty"` // base64 PNG quando status = QR_REQUIRED
}

// NewOpenWAClient — construtor explícito para testes e injeção.
func NewOpenWAClient(cfg OpenWAConfig) (*OpenWAClient, error) {
	if strings.TrimSpace(cfg.APIKey) == "" || strings.TrimSpace(cfg.BaseURL) == "" {
		return nil, ErrOpenWANotConfigured
	}
	timeout := cfg.Timeout
	if timeout <= 0 {
		timeout = 15 * time.Second
	}
	httpCl := cfg.HTTPClient
	if httpCl == nil {
		httpCl = &http.Client{Timeout: timeout}
	} else if httpCl.Timeout <= 0 {
		cloned := *httpCl
		cloned.Timeout = timeout
		httpCl = &cloned
	}
	return &OpenWAClient{
		apiKey:     cfg.APIKey,
		baseURL:    strings.TrimRight(cfg.BaseURL, "/"),
		httpClient: httpCl,
	}, nil
}

// NewOpenWAClientFromEnv lê as env vars OPENWA_BASE_URL e OPENWA_API_KEY.
// Retorna (nil, ErrOpenWANotConfigured) quando o ambiente não tem OpenWA
// configurado — sinal legítimo para o caller desabilitar o canal.
func NewOpenWAClientFromEnv() (*OpenWAClient, error) {
	timeoutSec := 15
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
		"to":   waID,
		"text": text,
	}
	return c.postSend(ctx, sessionID, waID, payload)
}

// SendMedia envia mídia (imagem, vídeo, documento) com legenda opcional.
//
// mediaURL deve ser uma URL publicamente acessível pelo OpenWA.
func (c *OpenWAClient) SendMedia(ctx context.Context, sessionID, to, mediaURL, caption string) (*OpenWASendResult, error) {
	waID := normalizeToWhatsAppID(to)
	if waID == "" {
		return nil, fmt.Errorf("%w: %q", ErrOpenWAInvalidRecipient, to)
	}
	payload := map[string]any{
		"to":        waID,
		"media_url": mediaURL,
		"caption":   caption,
	}
	return c.postSend(ctx, sessionID, waID, payload)
}

// GetSessionStatus retorna o status da sessão do tenant no OpenWA.
// Retorna ErrOpenWASessionNotFound quando o tenant ainda não criou sessão.
func (c *OpenWAClient) GetSessionStatus(ctx context.Context, sessionID string) (*OpenWASession, error) {
	endpoint := fmt.Sprintf("%s/api/v1/sessions/%s", c.baseURL, sessionID)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, fmt.Errorf("%w: build request: %s", ErrOpenWAAPIError, err.Error())
	}
	c.applyAuth(req)

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("%w: http: %s", ErrOpenWAAPIError, err.Error())
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)

	if resp.StatusCode == http.StatusNotFound {
		return nil, ErrOpenWASessionNotFound
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("%w: status=%d raw=%s", ErrOpenWAAPIError, resp.StatusCode, truncate(string(body), 200))
	}

	var result struct {
		SessionID string `json:"session_id"`
		Status    string `json:"status"`
		QRCode    string `json:"qr_code,omitempty"`
	}
	if err := json.Unmarshal(body, &result); err != nil {
		return nil, fmt.Errorf("%w: decode response: %s", ErrOpenWAAPIError, err.Error())
	}

	return &OpenWASession{
		SessionID: result.SessionID,
		Status:    OpenWASessionStatus(result.Status),
		QRCode:    result.QRCode,
	}, nil
}

// CreateSession inicia (ou reinicia) a sessão do tenant no OpenWA.
// A resposta pode vir com status QR_REQUIRED — o caller deve exibir o QRCode
// para o tenant escanear. Idempotente: se a sessão já existe, retorna o status.
func (c *OpenWAClient) CreateSession(ctx context.Context, sessionID string) (*OpenWASession, error) {
	endpoint := fmt.Sprintf("%s/api/v1/sessions", c.baseURL)
	payload := map[string]any{"session_id": sessionID}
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

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("%w: http: %s", ErrOpenWAAPIError, err.Error())
	}
	defer resp.Body.Close()
	respBody, _ := io.ReadAll(resp.Body)

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("%w: status=%d raw=%s", ErrOpenWAAPIError, resp.StatusCode, truncate(string(respBody), 200))
	}

	var result struct {
		SessionID string `json:"session_id"`
		Status    string `json:"status"`
		QRCode    string `json:"qr_code,omitempty"`
	}
	if err := json.Unmarshal(respBody, &result); err != nil {
		return nil, fmt.Errorf("%w: decode response: %s", ErrOpenWAAPIError, err.Error())
	}

	return &OpenWASession{
		SessionID: result.SessionID,
		Status:    OpenWASessionStatus(result.Status),
		QRCode:    result.QRCode,
	}, nil
}

// DeleteSession desconecta e remove a sessão do tenant do OpenWA.
func (c *OpenWAClient) DeleteSession(ctx context.Context, sessionID string) error {
	endpoint := fmt.Sprintf("%s/api/v1/sessions/%s", c.baseURL, sessionID)
	req, err := http.NewRequestWithContext(ctx, http.MethodDelete, endpoint, nil)
	if err != nil {
		return fmt.Errorf("%w: build request: %s", ErrOpenWAAPIError, err.Error())
	}
	c.applyAuth(req)

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("%w: http: %s", ErrOpenWAAPIError, err.Error())
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusNotFound {
		return ErrOpenWASessionNotFound
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		body, _ := io.ReadAll(resp.Body)
		return fmt.Errorf("%w: status=%d raw=%s", ErrOpenWAAPIError, resp.StatusCode, truncate(string(body), 200))
	}
	return nil
}

// ─────────────── internals ───────────────

type openWASendResponse struct {
	ID string `json:"id"`
	To string `json:"to,omitempty"`
}

type openWAErrorResponse struct {
	Error   string `json:"error"`
	Message string `json:"message"`
}

func (c *OpenWAClient) postSend(ctx context.Context, sessionID, waID string, payload map[string]any) (*OpenWASendResult, error) {
	endpoint := fmt.Sprintf("%s/api/v1/sessions/%s/messages/send", c.baseURL, sessionID)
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
	respBody, _ := io.ReadAll(resp.Body)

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
	return &OpenWASendResult{
		MessageID: result.ID,
		SessionID: sessionID,
		To:        waID,
	}, nil
}

// applyAuth injeta o X-API-Key em todas as requisições.
func (c *OpenWAClient) applyAuth(req *http.Request) {
	req.Header.Set("X-API-Key", c.apiKey)
}

// normalizeToWhatsAppID converte um número de telefone para o formato
// WhatsApp JID: "5511999990000@s.whatsapp.net".
// Aceita:
//   - "+5511999990000" → "5511999990000@s.whatsapp.net"
//   - "5511999990000"  → "5511999990000@s.whatsapp.net"
//   - "5511999990000@s.whatsapp.net" → inalterado
//
// Retorna "" quando o número não pode ser normalizado.
func normalizeToWhatsAppID(phone string) string {
	phone = strings.TrimSpace(phone)
	if phone == "" {
		return ""
	}
	// Já está no formato JID — mantém.
	if strings.HasSuffix(phone, "@s.whatsapp.net") {
		return phone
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
	if len(d) < 8 {
		// Muito curto para ser um número válido
		return ""
	}
	return d + "@s.whatsapp.net"
}

// ExtractPhoneFromWhatsAppID extrai o número de telefone do JID WhatsApp.
// "5511999990000@s.whatsapp.net" → "5511999990000"
// "5511999990000" → "5511999990000" (inalterado se já sem sufixo)
func ExtractPhoneFromWhatsAppID(jid string) string {
	return strings.TrimSuffix(jid, "@s.whatsapp.net")
}
