// Package handlers — OpenWASessionHandler expõe endpoints para o tenant
// gerenciar sua sessão WhatsApp via OpenWA (conectar número, ver QR,
// desconectar) e consultar o histórico de eventos de sessão.
//
// Rotas (todas exigem JWT + permissão settings:manage_integrations):
//
//	GET  /api/v1/comm/whatsapp/session         → status da sessão do tenant
//	POST /api/v1/comm/whatsapp/session         → criar/conectar (retorna QR ou status)
//	DELETE /api/v1/comm/whatsapp/session       → desconectar número
//	GET  /api/v1/comm/whatsapp/session/events  → histórico de eventos (paginado)
//
// O tenantID é derivado do JWT (pkgcontext.GetTenantID) — nunca do body.
// sessionID no OpenWA = tenantID do sistema (mapeamento 1:1 multi-tenant).

package handlers

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-comm/internal/service"
)

// OpenWASessionHandler — gerencia sessões OpenWA por tenant.
type OpenWASessionHandler struct {
	openWASvc *service.OpenWAService
}

// NewOpenWASessionHandler — construtor. openWASvc pode ser nil quando
// OPENWA_BASE_URL não está configurado; nesse caso todas as rotas
// devolvem 503 com mensagem clara.
func NewOpenWASessionHandler(openWASvc *service.OpenWAService) *OpenWASessionHandler {
	return &OpenWASessionHandler{openWASvc: openWASvc}
}

// notConfiguredResponse — resposta padronizada 503 quando o OpenWA não está configurado.
// Usa envelope response.Response para manter consistência com o restante da API.
func notConfiguredResponse(c *gin.Context) {
	unavailableResponse(c, "OpenWA service not configured on this server", "O serviço OpenWA não está configurado neste ambiente")
}

func unavailableResponse(c *gin.Context, msg, detail string) {
	unavailableStatusResponse(c, "NOT_CONFIGURED", msg, detail)
}

func temporarilyUnavailableResponse(c *gin.Context, msg, detail string) {
	unavailableStatusResponse(c, "UNAVAILABLE", msg, detail)
}

func unavailableStatusResponse(c *gin.Context, status, msg, detail string) {
	c.JSON(http.StatusServiceUnavailable, response.Response{
		Success:    false,
		Message:    msg,
		StatusCode: http.StatusServiceUnavailable,
		Data: gin.H{
			"status":  status,
			"message": detail,
		},
	})
}

func isOpenWAUnavailable(err error) bool {
	if err == nil {
		return false
	}
	if errors.Is(err, clients.ErrOpenWANotConfigured) {
		return true
	}
	return errors.Is(err, clients.ErrOpenWAAPIError) &&
		(strings.Contains(err.Error(), "status=401") || strings.Contains(err.Error(), "status=403"))
}

func isOpenWATemporarilyUnavailable(err error) bool {
	if err == nil {
		return false
	}
	if errors.Is(err, context.DeadlineExceeded) || errors.Is(err, context.Canceled) {
		return true
	}
	if !errors.Is(err, clients.ErrOpenWAAPIError) {
		return false
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "status=502") ||
		strings.Contains(msg, "status=503") ||
		strings.Contains(msg, "status=504") ||
		strings.Contains(msg, "no healthy upstream") ||
		strings.Contains(msg, "connection refused") ||
		strings.Contains(msg, "deadline exceeded") ||
		strings.Contains(msg, "context canceled") ||
		strings.Contains(msg, "client.timeout") ||
		strings.Contains(msg, "eof")
}

// GetSession godoc
// @Summary      Get WhatsApp session status
// @Description  Returns the current OpenWA/WhatsApp session status for the authenticated tenant. TenantID is derived from the JWT — never from the body.
// @Tags         whatsapp
// @Produce      json
// @Success      200  {object}  response.Response{data=handlers.openWASessionResp}
// @Failure      401  {object}  response.Response
// @Failure      503  {object}  response.Response
// @Router       /comm/whatsapp/session [get]
// @Security     BearerAuth
// GetSession — GET /api/v1/comm/whatsapp/session
// Retorna o status atual da sessão OpenWA do tenant.
func (h *OpenWASessionHandler) GetSession(c *gin.Context) {
	if !h.openWASvc.IsConfigured() {
		notConfiguredResponse(c)
		return
	}

	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.ValidationError(c, "tenant_id missing from context")
		return
	}

	sess, err := h.openWASvc.GetSessionStatus(c.Request.Context(), tenantID)
	if err != nil {
		if isOpenWANotFound(err) {
			response.Success(c, "Session not found", gin.H{
				"status":  "NOT_CONNECTED",
				"message": "Session not found. Use POST to start a new session.",
			})
			return
		}
		if isOpenWAUnavailable(err) {
			unavailableResponse(c, "OpenWA authentication failed", "Integração WhatsApp (OpenWA) não autenticada ou indisponível neste ambiente")
			return
		}
		if isOpenWATemporarilyUnavailable(err) {
			temporarilyUnavailableResponse(c, "OpenWA service temporarily unavailable", "O serviço WhatsApp está inicializando ou temporariamente indisponível. Tente novamente em instantes.")
			return
		}
		response.InternalError(c, err)
		return
	}

	response.Success(c, "Session retrieved", sessionResponse(sess))
}

// CreateSession godoc
// @Summary      Create or reconnect WhatsApp session
// @Description  Starts (or restarts) the OpenWA/WhatsApp session for the authenticated tenant. When the number is not yet connected, returns a QR code (202) for scanning. TenantID is derived from the JWT — never from the body.
// @Tags         whatsapp
// @Produce      json
// @Success      200  {object}  response.Response{data=handlers.openWASessionResp}
// @Success      202  {object}  response.Response{data=handlers.openWASessionResp}  "QR code required — scan to connect"
// @Failure      401  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Failure      503  {object}  response.Response
// @Router       /comm/whatsapp/session [post]
// @Security     BearerAuth
// CreateSession — POST /api/v1/comm/whatsapp/session
// Inicia (ou reinicia) a sessão OpenWA do tenant.
// Quando o número ainda não está conectado, retorna QR code para escaneamento.
func (h *OpenWASessionHandler) CreateSession(c *gin.Context) {
	if !h.openWASvc.IsConfigured() {
		notConfiguredResponse(c)
		return
	}

	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.ValidationError(c, "tenant_id missing from context")
		return
	}

	sess, err := h.openWASvc.CreateSession(c.Request.Context(), tenantID)
	if err != nil {
		if isOpenWAUnavailable(err) {
			unavailableResponse(c, "OpenWA authentication failed", "Integração WhatsApp (OpenWA) não autenticada ou indisponível neste ambiente")
			return
		}
		if isOpenWATemporarilyUnavailable(err) {
			temporarilyUnavailableResponse(c, "OpenWA service temporarily unavailable", "O serviço WhatsApp está inicializando ou temporariamente indisponível. Tente novamente em instantes.")
			return
		}
		response.InternalError(c, err)
		return
	}

	if sess.Status == clients.OpenWASessionStatusQRRequired {
		// 202 Accepted — ação extra do usuário necessária (escanear QR).
		response.Accepted(c, "QR code generated — scan to connect", sessionResponse(sess))
		return
	}

	response.Success(c, "Session created", sessionResponse(sess))
}

// DeleteSession godoc
// @Summary      Disconnect WhatsApp session
// @Description  Disconnects and removes the tenant's OpenWA/WhatsApp session. TenantID is derived from the JWT — never from the body.
// @Tags         whatsapp
// @Produce      json
// @Success      200  {object}  response.Response
// @Failure      401  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Failure      503  {object}  response.Response
// @Router       /comm/whatsapp/session [delete]
// @Security     BearerAuth
// DeleteSession — DELETE /api/v1/comm/whatsapp/session
// Desconecta e remove a sessão do tenant no OpenWA.
func (h *OpenWASessionHandler) DeleteSession(c *gin.Context) {
	if !h.openWASvc.IsConfigured() {
		notConfiguredResponse(c)
		return
	}

	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.ValidationError(c, "tenant_id missing from context")
		return
	}

	if err := h.openWASvc.DeleteSession(c.Request.Context(), tenantID); err != nil {
		if isOpenWANotFound(err) {
			response.Success(c, "Session not found", gin.H{"status": "NOT_CONNECTED"})
			return
		}
		if isOpenWAUnavailable(err) {
			unavailableResponse(c, "OpenWA authentication failed", "Integração WhatsApp (OpenWA) não autenticada ou indisponível neste ambiente")
			return
		}
		if isOpenWATemporarilyUnavailable(err) {
			temporarilyUnavailableResponse(c, "OpenWA service temporarily unavailable", "O serviço WhatsApp está inicializando ou temporariamente indisponível. Tente novamente em instantes.")
			return
		}
		response.InternalError(c, err)
		return
	}

	response.Success(c, "Session disconnected", gin.H{"status": "DISCONNECTED"})
}

// ─────────────── helpers ───────────────

type openWASessionResp struct {
	SessionID      string     `json:"session_id,omitempty"`
	Status         string     `json:"status"`
	QRCode         string     `json:"qr_code,omitempty"`
	Phone          string     `json:"phone,omitempty"`
	PushName       string     `json:"push_name,omitempty"`
	ConnectedAt    *time.Time `json:"connected_at,omitempty"`    // timestamp da última conexão bem-sucedida
	DisconnectedAt *time.Time `json:"disconnected_at,omitempty"` // timestamp da última desconexão
	UpdatedAt      *time.Time `json:"updated_at,omitempty"`      // última atualização da sessão
}

func sessionResponse(sess *clients.OpenWASession) openWASessionResp {
	return openWASessionResp{
		SessionID:      sess.SessionID,
		Status:         string(sess.Status),
		QRCode:         sess.QRCode,
		Phone:          sess.Phone,
		PushName:       sess.PushName,
		ConnectedAt:    sess.ConnectedAt,
		DisconnectedAt: sess.DisconnectedAt,
		UpdatedAt:      sess.UpdatedAt,
	}
}

func isOpenWANotFound(err error) bool {
	if err == nil {
		return false
	}
	return errors.Is(err, clients.ErrOpenWASessionNotFound)
}

// GetSessionEvents godoc
// @Summary      Get WhatsApp session event history
// @Description  Returns the paginated history of session status changes (connected, disconnected, QR generated…) for the authenticated tenant. Query params: limit (default 50, max 100), offset (default 0).
// @Tags         whatsapp
// @Produce      json
// @Param        limit   query  int  false  "Number of events (1-100, default 50)"
// @Param        offset  query  int  false  "Pagination offset (default 0)"
// @Success      200     {object}  response.Response{data=[]handlers.sessionEventResp}
// @Failure      401     {object}  response.Response
// @Failure      503     {object}  response.Response
// @Router       /comm/whatsapp/session/events [get]
// @Security     BearerAuth
// GetSessionEvents — GET /api/v1/comm/whatsapp/session/events
// Retorna o histórico paginado de eventos de mudança de estado da sessão OpenWA do tenant.
func (h *OpenWASessionHandler) GetSessionEvents(c *gin.Context) {
	if !h.openWASvc.IsConfigured() {
		notConfiguredResponse(c)
		return
	}

	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.ValidationError(c, "tenant_id missing from context")
		return
	}

	limit := queryIntParam(c, "limit", 50)
	offset := queryIntParam(c, "offset", 0)

	events, err := h.openWASvc.ListSessionEvents(c.Request.Context(), tenantID, limit, offset)
	if err != nil {
		response.InternalError(c, err)
		return
	}

	resp := make([]sessionEventResp, 0, len(events))
	for _, ev := range events {
		resp = append(resp, sessionEventResp{
			ID:         ev.ID,
			EventType:  ev.EventType,
			StatusRaw:  ev.StatusRaw,
			Phone:      ev.Phone,
			OccurredAt: ev.OccurredAt,
		})
	}

	response.Success(c, "Session events retrieved", resp)
}

// sessionEventResp é a representação pública de um evento de sessão.
type sessionEventResp struct {
	ID         string    `json:"id"`
	EventType  string    `json:"event_type"`
	StatusRaw  string    `json:"status_raw,omitempty"`
	Phone      string    `json:"phone,omitempty"`
	OccurredAt time.Time `json:"occurred_at"`
}

// queryIntParam lê um parâmetro inteiro da query string com fallback para defaultVal.
func queryIntParam(c *gin.Context, key string, defaultVal int) int {
	raw := c.Query(key)
	if raw == "" {
		return defaultVal
	}
	v, err := strconv.Atoi(raw)
	if err != nil || v < 0 {
		return defaultVal
	}
	return v
}
