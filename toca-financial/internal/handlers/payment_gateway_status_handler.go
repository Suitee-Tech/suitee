package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/response"
	chargedomain "github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/providers"
)

// newAuditID gera um ID único para entradas do log de auditoria.
func newAuditID() string {
	return fmt.Sprintf("audit-%d", time.Now().UnixNano())
}

// ── Audit log em memória (ring buffer, 500 eventos) ──────────────────────────
// Em produção, persista em banco ou envie para o observability stack.

const auditCapacity = 500

type WebhookAuditEntry struct {
	ID          string    `json:"id"`
	TenantID    string    `json:"-"`
	ReceivedAt  time.Time `json:"received_at"`
	Provider    string                   `json:"provider"`
	EventType   string                   `json:"event_type"`
	ChargeID    string                   `json:"charge_id,omitempty"`
	ExternalID  string                   `json:"external_id,omitempty"`
	AmountCents int64                    `json:"amount_cents,omitempty"`
	Status      string                   `json:"status"` // processed | ignored | error | signature_invalid | ip_blocked
	ErrorMsg    string                   `json:"error_msg,omitempty"`
	SourceIP    string                   `json:"source_ip"`
	HTTPStatus  int                      `json:"http_status"`
	RawPayload  string                   `json:"raw_payload,omitempty"` // truncado a 2 KB
}

var (
	auditMu  sync.RWMutex
	auditLog []WebhookAuditEntry
)

// AppendAudit adiciona uma entrada ao ring buffer.
func AppendAudit(e WebhookAuditEntry) {
	auditMu.Lock()
	defer auditMu.Unlock()
	if len(auditLog) >= auditCapacity {
		auditLog = auditLog[1:]
	}
	auditLog = append(auditLog, e)
}

// ── PaymentGatewayStatusHandler ─────────────────────────────────────────────

// PaymentGatewayStatusHandler expõe endpoints administrativos do gateway:
//   GET  /payment-gateway/status   — estado atual da configuração
//   POST /payment-gateway/test     — dispara ping de conectividade ao provedor
//   GET  /payment-gateway/audit    — log dos últimos N webhooks recebidos
//   POST /payment-gateway/simulate — injeta webhook sintético (sandbox)
type PaymentGatewayStatusHandler struct {
	Gateway       providers.PaymentGateway
	ChargeService interface {
		GetByID(ctx context.Context, tenantID, id string) (*chargedomain.Charge, error)
		MarkPaidIdempotent(ctx context.Context, tenantID, id, paymentMethod string, paidAmount float64, paymentID string, paidAt time.Time) (*chargedomain.Charge, error)
	}
	WebhookPublicURL string
}

// GatewayStatusResponse é o payload de /payment-gateway/status.
type GatewayStatusResponse struct {
	// Configured indica se um provider real está wired.
	Configured bool `json:"configured"`
	// Provider é o nome do adaptador ativo (asaas, stripe, abacatepay, generic, sandbox).
	Provider string `json:"provider"`
	// WebhookURL é a URL completa que deve ser registrada no painel do gateway.
	WebhookURL string `json:"webhook_url"`
	// SignatureVerification indica se o HMAC está configurado.
	SignatureVerification bool `json:"signature_verification"`
	// IPAllowlistEnabled indica se a allowlist de IP está ativa.
	IPAllowlistEnabled bool `json:"ip_allowlist_enabled"`
	// AllowedIPs lista os CIDRs/IPs permitidos (pode estar vazio).
	AllowedIPs []string `json:"allowed_ips"`
	// SandboxMode é true quando PAYMENT_GATEWAY_PROVIDER=sandbox.
	SandboxMode bool `json:"sandbox_mode"`
	// DocsURL aponta para o Swagger desta instância.
	DocsURL string `json:"docs_url"`
	// LastWebhookAt é o timestamp do último webhook recebido (do audit log).
	LastWebhookAt *time.Time `json:"last_webhook_at,omitempty"`
	// LastWebhookStatus é o status do último webhook.
	LastWebhookStatus string `json:"last_webhook_status,omitempty"`
}

// Status godoc
//
// @Summary     Status do Gateway de Pagamento
// @Description Retorna o estado atual da configuração do gateway de pagamento do tenant.
//
//	Inclui qual provedor está ativo, se a assinatura HMAC está configurada,
//	a URL do webhook a registrar no painel do gateway e se o modo sandbox está ativo.
//
// @Tags        payment-gateway
// @Produce     json
// @Security    BearerAuth
// @Success     200 {object} handlers.GatewayStatusResponse
// @Failure     403 {object} response.ErrorResponse
// @Router      /financial-settings/payment-gateway/status [get]
func (h *PaymentGatewayStatusHandler) Status(c *gin.Context) {
	cfg := providers.GatewayConfigFromEnv()
	pubURL := strings.TrimRight(h.WebhookPublicURL, "/")
	if pubURL == "" {
		pubURL = strings.TrimRight(os.Getenv("PUBLIC_GATEWAY_URL"), "/")
	}

	resp := GatewayStatusResponse{
		Configured:            h.Gateway != nil,
		Provider:              cfg.Provider,
		WebhookURL:            pubURL + "/webhooks/payment",
		SignatureVerification: cfg.WebhookSecret != "",
		IPAllowlistEnabled:    len(cfg.AllowedIPs) > 0,
		AllowedIPs:            cfg.AllowedIPs,
		SandboxMode:           cfg.Provider == "sandbox",
		DocsURL:               pubURL + "/api/v1/swagger/index.html",
	}
	if resp.Provider == "" {
		resp.Provider = "none"
	}

	// Último evento do audit log do próprio tenant (isolamento multi-tenant).
	tenantID, _ := pkgcontext.GetTenantID(c.Request.Context())
	if tenantID != "" {
		auditMu.RLock()
		for i := len(auditLog) - 1; i >= 0; i-- {
			if auditLog[i].TenantID == tenantID {
				last := auditLog[i]
				resp.LastWebhookAt = &last.ReceivedAt
				resp.LastWebhookStatus = last.Status
				break
			}
		}
		auditMu.RUnlock()
	}

	c.JSON(http.StatusOK, resp)
}

// GatewayTestResponse é o payload de /payment-gateway/test.
type GatewayTestResponse struct {
	Success     bool   `json:"success"`
	Provider    string `json:"provider"`
	Message     string `json:"message"`
	LatencyMS   int64  `json:"latency_ms"`
	HTTPStatus  int    `json:"http_status,omitempty"`
	WebhookURL  string `json:"webhook_url"`
	Instruction string `json:"instruction,omitempty"`
}

// Test godoc
//
// @Summary     Testar Conexão com Gateway
// @Description Faz um ping de conectividade ao provedor configurado e valida
//
//	que as credenciais estão corretas. Para o modo sandbox, o teste é
//	sempre bem-sucedido (sem rede). Para outros provedores, faz uma
//	chamada leve de autenticação à API do gateway.
//
// @Tags        payment-gateway
// @Produce     json
// @Security    BearerAuth
// @Success     200 {object} handlers.GatewayTestResponse
// @Failure     403 {object} response.ErrorResponse
// @Failure     503 {object} handlers.GatewayTestResponse
// @Router      /financial-settings/payment-gateway/test [post]
func (h *PaymentGatewayStatusHandler) Test(c *gin.Context) {
	log := logger.FromContext(c.Request.Context())
	cfg := providers.GatewayConfigFromEnv()
	pubURL := strings.TrimRight(os.Getenv("PUBLIC_GATEWAY_URL"), "/")
	wURL := pubURL + "/webhooks/payment"

	if h.Gateway == nil || cfg.Provider == "" || cfg.Provider == "none" {
		c.JSON(http.StatusOK, GatewayTestResponse{
			Success:     false,
			Provider:    "none",
			Message:     "Nenhum gateway configurado. Defina PAYMENT_GATEWAY_PROVIDER no servidor.",
			WebhookURL:  wURL,
			Instruction: "Configure PAYMENT_GATEWAY_PROVIDER=asaas (ou stripe/abacatepay/generic) e reinicie o serviço.",
		})
		return
	}

	if cfg.Provider == "sandbox" {
		c.JSON(http.StatusOK, GatewayTestResponse{
			Success:    true,
			Provider:   "sandbox",
			Message:    "Modo sandbox ativo. Links determinísticos sem rede. Configure um gateway real para produção.",
			LatencyMS:  0,
			WebhookURL: wURL,
		})
		return
	}

	if cfg.Provider == "generic" {
		c.JSON(http.StatusOK, GatewayTestResponse{
			Success:     true,
			Provider:    "generic",
			Message:     "Modo generic ativo. Webhooks aceitos em " + wURL + ". Links de pagamento gerenciados externamente.",
			WebhookURL:  wURL,
			Instruction: "Envie POST " + wURL + " com o payload normalizado para confirmar pagamentos.",
		})
		return
	}

	start := time.Now()
	testURL, testHeaders := gatewayPingRequest(cfg)
	latency := int64(0)
	httpStatus := 0
	success := false
	msg := ""

	if testURL != "" {
		req, err := http.NewRequestWithContext(c.Request.Context(), "GET", testURL, nil)
		if err == nil {
			for k, v := range testHeaders {
				req.Header.Set(k, v)
			}
			client := &http.Client{Timeout: 8 * time.Second}
			resp, err2 := client.Do(req)
			latency = time.Since(start).Milliseconds()
			if err2 == nil {
				defer resp.Body.Close()
				io.Copy(io.Discard, io.LimitReader(resp.Body, 1<<15))
				httpStatus = resp.StatusCode
				success = resp.StatusCode < 400
				if success {
					msg = "Conexão com " + cfg.Provider + " bem-sucedida."
				} else {
					msg = "Credencial inválida ou acesso negado pelo " + cfg.Provider + " (HTTP " + http.StatusText(resp.StatusCode) + ")."
				}
			} else {
				msg = "Falha ao conectar ao " + cfg.Provider + ": " + err2.Error()
				log.Warn("gateway ping failed", "provider", cfg.Provider, "error", err2)
			}
		}
	} else {
		msg = "Ping não suportado para " + cfg.Provider + ". Teste enviando um webhook de teste pelo painel do provedor."
		success = cfg.APIKey != ""
		latency = time.Since(start).Milliseconds()
	}

	status := http.StatusOK
	if !success {
		status = http.StatusServiceUnavailable
	}
	c.JSON(status, GatewayTestResponse{
		Success:    success,
		Provider:   cfg.Provider,
		Message:    msg,
		LatencyMS:  latency,
		HTTPStatus: httpStatus,
		WebhookURL: wURL,
	})
}

// gatewayPingRequest retorna URL + headers de um request de ping leve por provider.
func gatewayPingRequest(cfg providers.GatewayConfig) (url string, headers map[string]string) {
	switch cfg.Provider {
	case "asaas":
		base := cfg.BaseURL
		if base == "" {
			base = "https://api.asaas.com/v3"
		}
		return base + "/myaccount", map[string]string{"access_token": cfg.APIKey}
	case "stripe":
		return "https://api.stripe.com/v1/balance", map[string]string{
			"Authorization": "Bearer " + cfg.APIKey,
		}
	case "abacatepay":
		base := cfg.BaseURL
		if base == "" {
			base = "https://api.abacatepay.com/v1"
		}
		return base + "/me", map[string]string{
			"Authorization": "Bearer " + cfg.APIKey,
		}
	}
	return "", nil
}

// Audit godoc
//
// @Summary     Log de Auditoria de Webhooks
// @Description Retorna os últimos eventos de webhook recebidos pelo gateway,
//
//	com status de processamento, IP de origem, event_type e charge_id.
//	Máximo de 500 eventos em memória (ring buffer).
//
// @Tags        payment-gateway
// @Produce     json
// @Security    BearerAuth
// @Param       limit  query int false "Máximo de registros (padrão 50, max 500)"
// @Param       status query string false "Filtro por status: processed | ignored | error | signature_invalid | ip_blocked"
// @Success     200 {object} map[string]any
// @Failure     403 {object} response.ErrorResponse
// @Router      /financial-settings/payment-gateway/audit [get]
func (h *PaymentGatewayStatusHandler) Audit(c *gin.Context) {
	limit := 50
	if v := c.Query("limit"); v != "" {
		json.Unmarshal([]byte(v), &limit)
	}
	if limit <= 0 || limit > auditCapacity {
		limit = auditCapacity
	}
	filterStatus := c.Query("status")

	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil || tenantID == "" {
		response.Success(c, "audit log", gin.H{
			"events": []WebhookAuditEntry{},
			"total":  0,
			"counts": map[string]int{},
		})
		return
	}

	auditMu.RLock()
	tenantEntries := make([]WebhookAuditEntry, 0)
	for _, e := range auditLog {
		if e.TenantID == tenantID {
			tenantEntries = append(tenantEntries, e)
		}
	}
	auditMu.RUnlock()

	// Inverte (mais recente primeiro) e filtra
	result := make([]WebhookAuditEntry, 0, limit)
	for i := len(tenantEntries) - 1; i >= 0 && len(result) < limit; i-- {
		e := tenantEntries[i]
		if filterStatus != "" && e.Status != filterStatus {
			continue
		}
		// Trunca payload raw para 512 bytes na resposta
		if len(e.RawPayload) > 512 {
			e.RawPayload = e.RawPayload[:512] + "…[truncado]"
		}
		result = append(result, e)
	}

	// Contagem por status
	counts := map[string]int{}
	for _, e := range tenantEntries {
		counts[e.Status]++
	}

	response.Success(c, "audit log", gin.H{
		"events": result,
		"total":  len(tenantEntries),
		"counts": counts,
	})
}

// SimulateRequest é o payload de /payment-gateway/simulate.
type SimulateRequest struct {
	ChargeID    string `json:"charge_id" binding:"required"`
	AmountCents int64  `json:"amount_cents"`
	EventType   string `json:"event_type"` // payment.confirmed | payment.failed | payment.refunded
}

// Simulate godoc
//
// @Summary     Simular Webhook de Pagamento
// @Description Injeta um webhook sintético para testar o fluxo completo de confirmação
//
//	sem depender de chamada externa. Disponível apenas com provider=sandbox.
//	Envia um POST /webhooks/payment com payload normalizado e retorna
//	o resultado do processamento.
//
// @Tags        payment-gateway
// @Accept      json
// @Produce     json
// @Security    BearerAuth
// @Param       request body handlers.SimulateRequest true "Dados da simulação"
// @Success     200 {object} map[string]any "Resultado da simulação"
// @Failure     400 {object} response.ErrorResponse
// @Failure     422 {object} response.ErrorResponse "Provider não é sandbox"
// @Router      /financial-settings/payment-gateway/simulate [post]
func (h *PaymentGatewayStatusHandler) Simulate(c *gin.Context) {
	log := logger.FromContext(c.Request.Context())
	cfg := providers.GatewayConfigFromEnv()

	if cfg.Provider != "sandbox" && cfg.Provider != "" {
		response.Error(c, http.StatusUnprocessableEntity,
			"simulação disponível apenas no modo sandbox (PAYMENT_GATEWAY_PROVIDER=sandbox)")
		return
	}

	var req SimulateRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Error(c, http.StatusBadRequest, err.Error())
		return
	}
	if req.EventType == "" {
		req.EventType = "payment.confirmed"
	}
	if req.AmountCents <= 0 {
		req.AmountCents = 100 // 1 real simbólico
	}

	// Monta payload genérico e chama o webhook local
	payload := map[string]any{
		"event_type":   req.EventType,
		"charge_id":    req.ChargeID,
		"external_id":  "SIM-" + req.ChargeID[:min(8, len(req.ChargeID))],
		"amount_cents": req.AmountCents,
		"paid_at":      time.Now().UTC().Format(time.RFC3339),
	}
	raw, _ := json.Marshal(payload)

	// Chama o endpoint de webhook interno para validar o fluxo completo
	pubURL := strings.TrimRight(os.Getenv("PUBLIC_GATEWAY_URL"), "/")
	webhookURL := "http://localhost:" + os.Getenv("PORT")
	if webhookURL == "http://localhost:" {
		webhookURL = "http://localhost:8085"
	}
	webhookURL += "/webhooks/payment"

	wReq, _ := http.NewRequestWithContext(c.Request.Context(), "POST", webhookURL, bytes.NewReader(raw))
	wReq.Header.Set("Content-Type", "application/json")
	client := &http.Client{Timeout: 10 * time.Second}
	wResp, err := client.Do(wReq)

	result := map[string]any{
		"simulated_payload": payload,
		"webhook_url":       pubURL + "/webhooks/payment",
	}
	if err != nil {
		log.Warn("gateway simulate: webhook call failed", "error", err)
		result["success"] = false
		result["error"] = err.Error()
		result["note"] = "O webhook interno não respondeu. Verifique se o serviço está rodando."
	} else {
		defer wResp.Body.Close()
		body, _ := io.ReadAll(io.LimitReader(wResp.Body, 1<<15))
		result["success"] = wResp.StatusCode < 400
		result["http_status"] = wResp.StatusCode
		var respJSON any
		if json.Unmarshal(body, &respJSON) == nil {
			result["response"] = respJSON
		} else {
			result["response"] = string(body)
		}
	}

	response.Success(c, "simulação de webhook executada", result)
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}
