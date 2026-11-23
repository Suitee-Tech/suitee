// Package handlers — OpenWASessionHandler expõe endpoints para o tenant
// gerenciar sua sessão WhatsApp via OpenWA (conectar número, ver QR,
// desconectar).
//
// Rotas (todas exigem JWT + permissão settings:manage_integrations):
//
//	GET  /api/v1/comm/whatsapp/session      → status da sessão do tenant
//	POST /api/v1/comm/whatsapp/session      → criar/conectar (retorna QR ou status)
//	DELETE /api/v1/comm/whatsapp/session    → desconectar número
//
// O tenantID é derivado do JWT (pkgcontext.GetTenantID) — nunca do body.
// sessionID no OpenWA = tenantID do sistema (mapeamento 1:1 multi-tenant).

package handlers

import (
	"net/http"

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
	c.JSON(http.StatusServiceUnavailable, response.Response{
		Success:    false,
		Message:    "OpenWA service not configured on this server",
		StatusCode: http.StatusServiceUnavailable,
		Data: gin.H{
			"status":  "NOT_CONFIGURED",
			"message": "O serviço OpenWA não está configurado neste ambiente",
		},
	})
}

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
		response.InternalError(c, err)
		return
	}

	response.Success(c, "Session retrieved", sessionResponse(sess))
}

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
		response.InternalError(c, err)
		return
	}

	if sess.Status == clients.OpenWASessionStatusQRRequired {
		// 202 Accepted — ação extra do usuário necessária (escanear QR).
		c.JSON(http.StatusAccepted, response.Response{
			Success:    true,
			Message:    "QR code generated — scan to connect",
			StatusCode: http.StatusAccepted,
			Data:       sessionResponse(sess),
		})
		return
	}

	response.Success(c, "Session created", sessionResponse(sess))
}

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
		response.InternalError(c, err)
		return
	}

	response.Success(c, "Session disconnected", gin.H{"status": "DISCONNECTED"})
}

// ─────────────── helpers ───────────────

type openWASessionResp struct {
	SessionID string `json:"session_id,omitempty"`
	Status    string `json:"status"`
	QRCode    string `json:"qr_code,omitempty"`
}

func sessionResponse(sess *clients.OpenWASession) openWASessionResp {
	return openWASessionResp{
		SessionID: sess.SessionID,
		Status:    string(sess.Status),
		QRCode:    sess.QRCode,
	}
}

func isOpenWANotFound(err error) bool {
	if err == nil {
		return false
	}
	msg := err.Error()
	return containsStr(msg, "session not found") || containsStr(msg, "ErrOpenWASessionNotFound")
}

func containsStr(s, sub string) bool {
	for i := 0; i <= len(s)-len(sub); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}
