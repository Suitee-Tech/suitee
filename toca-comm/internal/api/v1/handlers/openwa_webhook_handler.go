// Package handlers — OpenWAWebhookHandler processa mensagens inbound
// enviadas pelo OpenWA para a plataforma.
//
// Fluxo de roteamento:
//
//  1. POST /api/v1/webhooks/openwa — sem JWT (OpenWA envia sem auth header)
//     Protegido por HMAC-SHA256 com OPENWA_WEBHOOK_SECRET (X-OpenWA-Signature).
//
//  2. Apenas eventos "message.received" são processados; outros são ignorados
//     silenciosamente (200 sempre — evitar retry loop).
//
//  3. sessionId → tenantID (mapeamento 1:1 multi-tenant).
//
//  4. phone extraído de from "5511999990000@s.whatsapp.net" → "5511999990000".
//
//  5a. Canal existente: persistir mensagem no canal + broadcast Hub WebSocket.
//
//  5b. Canal novo: criar canal ChannelTypeWhatsApp + EnsureLeadForPhone no CRM
//     + vincular canal ao lead + persistir mensagem.
//
// Resposta SEMPRE 200 — OpenWA interpreta qualquer outro status como
// falha e reentrega indefinidamente (retry loop). Erros de processamento
// são absorvidos em log; a mensagem pode ser perdida, mas o loop não.

package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/toca-comm/internal/domain/message"
	"github.com/oginoino/toca/toca-comm/internal/domain/notification"
	"github.com/oginoino/toca/toca-comm/internal/repository"
	"github.com/oginoino/toca/toca-comm/internal/service"
)

// OpenWAWebhookHandler — handler do webhook inbound do OpenWA.
type OpenWAWebhookHandler struct {
	repo         repository.MessageRepository
	msgService   *service.MessageService
	leadService  *service.OpenWALeadService
	crmClient    *clients.CrmClient
	inAppService *service.InAppNotificationService
}

// NewOpenWAWebhookHandler — construtor.
//
// repo é necessário para GetChannelByExternalPhone e CreateChannel direto
// no JSONB (sem JWT de usuário no contexto — webhook é evento externo).
// msgService.Hub() é usado para broadcast WebSocket após salvar mensagem.
// leadService cria/busca o lead no CRM para números desconhecidos.
// crmClient busca dados completos do lead (nome, brokerID) para enriquecer a mensagem.
// inAppService envia notificação in-app ao operador assignado.
func NewOpenWAWebhookHandler(
	repo repository.MessageRepository,
	msgService *service.MessageService,
	leadService *service.OpenWALeadService,
	crmClient *clients.CrmClient,
	inAppService *service.InAppNotificationService,
) *OpenWAWebhookHandler {
	return &OpenWAWebhookHandler{
		repo:         repo,
		msgService:   msgService,
		leadService:  leadService,
		crmClient:    crmClient,
		inAppService: inAppService,
	}
}

// Receive — POST /api/v1/webhooks/openwa
//
// Sempre responde 200. Rejeita e dropa silenciosamente quando:
//   - Assinatura inválida (ou ausente em produção)
//   - Payload inválido / evento desconhecido
func (h *OpenWAWebhookHandler) Receive(c *gin.Context) {
	body, err := io.ReadAll(c.Request.Body)
	if err != nil {
		logger.WarnContext(c.Request.Context(), "openwa webhook: failed to read body", "error", err.Error())
		c.Status(http.StatusOK)
		return
	}

	// P2/M10: mesmo padrão do WhatsApp/SMS — fail-closed em produção sem secret.
	secret, requireSignature, release := webhookSignatureMode("OPENWA_WEBHOOK_SECRET")
	if !requireSignature {
		if release {
			rejectUnsignedWebhook("openwa", "OPENWA_WEBHOOK_SECRET", "missing_secret_in_release")
			c.Status(http.StatusOK)
			return
		}
		rejectUnsignedWebhook("openwa", "OPENWA_WEBHOOK_SECRET", "missing_secret_dev")
	} else {
		sig := c.GetHeader("X-OpenWA-Signature")
		// OpenWA usa o mesmo formato da Meta: "sha256=HEX"
		if !verifyMetaSignature(secret, body, sig) {
			logger.WarnContext(c.Request.Context(), "openwa webhook: signature mismatch",
				"received_sig", sig,
			)
			c.Status(http.StatusOK)
			return
		}
	}

	var event openWAWebhookEvent
	if err := json.Unmarshal(body, &event); err != nil {
		logger.WarnContext(c.Request.Context(), "openwa webhook: invalid JSON", "error", err.Error())
		c.Status(http.StatusOK)
		return
	}

	// session.status → emite evento WS para o frontend atualizar o card em tempo real.
	if event.Event == "session.status" {
		h.processSessionStatus(c.Request.Context(), event)
		c.Status(http.StatusOK)
		return
	}

	// Apenas mensagens recebidas interessam agora.
	if event.Event != "message.received" {
		logger.InfoContext(c.Request.Context(), "openwa webhook: ignored event",
			"event", event.Event,
			"session_id", event.SessionID,
		)
		c.Status(http.StatusOK)
		return
	}

	if err := h.processInboundMessage(c, event); err != nil {
		logger.WarnContext(c.Request.Context(), "openwa webhook: processing error (message may be lost)",
			"error", err.Error(),
			"session_id", event.SessionID,
			"message_id", event.Data.ID,
		)
	}

	c.Status(http.StatusOK)
}

// processSessionStatus trata eventos session.status do OpenWA e emite WS
// para o frontend atualizar o card WhatsApp em tempo real (sem polling).
func (h *OpenWAWebhookHandler) processSessionStatus(ctx context.Context, event openWAWebhookEvent) {
	tenantID := event.SessionID
	if tenantID == "" || h.msgService == nil {
		return
	}
	hub := h.msgService.Hub()
	if hub == nil {
		return
	}
	payload := map[string]interface{}{
		"session_id": tenantID,
	}
	// Propaga o status raw do OpenWA para o frontend
	if statusRaw, ok := event.Data.Extra["status"]; ok {
		payload["status"] = statusRaw
	}
	hub.BroadcastEventToTenantInternal(tenantID, "whatsapp_session_changed", payload)
	logger.InfoContext(ctx, "openwa webhook: session status broadcast",
		"tenant_id", tenantID,
		"event", event.Event,
	)
}

// processInboundMessage trata um evento "message.received" do OpenWA.
func (h *OpenWAWebhookHandler) processInboundMessage(c *gin.Context, event openWAWebhookEvent) error {
	ctx := c.Request.Context()
	tenantID := event.SessionID // mapeamento 1:1 multi-tenant
	if tenantID == "" {
		return nil // evento sem tenantID — ignorar
	}

	// Guard: sem repositório (testes unitários sem infra) → no-op.
	if h.repo == nil {
		return nil
	}

	// Extrai número do contato (remove sufixo JID WhatsApp).
	phone := clients.ExtractPhoneFromWhatsAppID(event.Data.From)
	phone = strings.TrimSpace(phone)
	if phone == "" {
		logger.WarnContext(ctx, "openwa webhook: empty phone in event.data.from",
			"from", event.Data.From,
			"session_id", tenantID,
		)
		return nil
	}

	body := event.Data.Body
	if body == "" && event.Data.Type != "text" {
		// Mídia sem legenda — usamos placeholder para manter o histórico.
		body = "[" + event.Data.Type + "]"
	}

	// Busca canal existente pelo telefone externo.
	ch, err := h.repo.GetChannelByExternalPhone(ctx, tenantID, phone)
	if err != nil && !errors.Is(err, message.ErrChannelNotFound) {
		// Erro real de banco — aborta para evitar criar canal duplicado.
		return err
	}

	// Busca dados completos do lead no CRM para enriquecer a mensagem.
	// Falha silenciosa — não bloqueia a persistência da mensagem.
	var lead *clients.LeadDTO
	if h.crmClient != nil {
		lead, _ = h.crmClient.FindLeadByPhone(ctx, tenantID, phone)
	}

	if ch == nil {
		// Número desconhecido — criar lead + canal.
		ch, err = h.ensureWhatsAppChannel(ctx, tenantID, phone)
		if err != nil {
			return err
		}
		// Após criar canal, re-tenta buscar lead criado pelo EnsureLeadForPhone.
		if lead == nil && h.crmClient != nil {
			lead, _ = h.crmClient.FindLeadByPhone(ctx, tenantID, phone)
		}
	}

	// ── Enriquecimento: nome do remetente e participante ────────────────────

	// 1. Usar o nome real do lead como senderName (fallback: o número)
	senderName := phone
	if lead != nil && lead.Name != "" {
		senderName = lead.Name
	}

	// 2. Atualizar nome do canal para o nome real do lead (se ainda for o default)
	if lead != nil && lead.Name != "" {
		defaultName := "WhatsApp +" + phone
		if ch.Name == defaultName {
			if _, updateErr := h.repo.UpdateChannel(ctx, ch.ID, tenantID, map[string]interface{}{
				"name": lead.Name,
			}); updateErr == nil {
				ch.Name = lead.Name
			}
		}
	}

	// 3. Adicionar operador assignado como participante do canal (se não for já)
	if lead != nil && lead.AssignedBrokerID != "" {
		if !containsString(ch.Participants, lead.AssignedBrokerID) {
			newParticipants := append(ch.Participants, lead.AssignedBrokerID)
			if updateErr := h.repo.UpdateChannelParticipants(ctx, ch.ID, tenantID, newParticipants); updateErr == nil {
				ch.Participants = newParticipants
			} else {
				logger.WarnContext(ctx, "openwa webhook: failed to add broker to channel participants",
					"channel_id", ch.ID,
					"broker_id", lead.AssignedBrokerID,
					"error", updateErr.Error(),
				)
			}
		}
	}

	// ── Persiste a mensagem ─────────────────────────────────────────────────
	msg := message.NewMessage(ch.ID, tenantID, "openwa:"+phone, senderName, body)
	if err := h.repo.SaveMessage(ctx, msg); err != nil {
		return err
	}

	// Atualiza last_message do canal.
	_ = h.repo.UpdateChannelLastMessage(ctx, tenantID, ch.ID, msg)

	// ── Broadcast WebSocket em tempo real ────────────────────────────────────
	if hub := h.msgService.Hub(); hub != nil {
		if len(ch.Participants) > 0 {
			// Usa BroadcastMessage (tipo "new_message") — mesmo evento que o SendMessage
			// outbound usa, garantindo que o frontend reaja da mesma forma ao inbound.
			hub.BroadcastMessage(tenantID, ch.Participants, msg)
		} else {
			// Sem participantes humanos ainda — broadcast para todo o tenant
			// para que o painel possa mostrar a conversa nova.
			hub.BroadcastEventToTenantInternal(tenantID, "new_message", msg)
		}
	}

	// ── Notificação in-app ao operador assignado ─────────────────────────────
	if h.inAppService != nil && lead != nil && lead.AssignedBrokerID != "" {
		notifTitle := fmt.Sprintf("Nova mensagem WhatsApp de %s", senderName)
		notifContent := body
		if len(notifContent) > 100 {
			notifContent = notifContent[:97] + "..."
		}
		notifLink := "/mensagens/" + ch.ID
		notifData := map[string]interface{}{
			"channel_id": ch.ID,
			"phone":      phone,
			"lead_id":    lead.ID,
		}
		dedupID := fmt.Sprintf("openwa-inbound-%s-%s", ch.ID, msg.ID)
		_, _ = h.inAppService.CreateIdempotent(
			ctx, dedupID,
			tenantID, lead.AssignedBrokerID,
			notification.InAppTypeChatMessage,
			notification.PriorityNormal,
			notifTitle, notifContent, notifLink, notifData,
		)
	}

	logger.InfoContext(ctx, "openwa webhook: message processed",
		"tenant_id", tenantID,
		"channel_id", ch.ID,
		"phone", phone,
		"sender_name", senderName,
		"message_id", msg.ID,
	)
	return nil
}

// ensureWhatsAppChannel cria canal + lead para número desconhecido.
func (h *OpenWAWebhookHandler) ensureWhatsAppChannel(ctx context.Context, tenantID, phone string) (*message.Channel, error) {
	// 1. Garantir lead no CRM — apenas para números individuais.
	// Grupos (@g.us) e newsletters (@newsletter) não são leads válidos.
	var leadID string
	isIndividual := !strings.Contains(phone, "@g.us") &&
		!strings.Contains(phone, "@newsletter") &&
		!strings.Contains(phone, "@broadcast")
	if isIndividual {
		var err error
		leadID, err = h.leadService.EnsureLeadForPhone(ctx, tenantID, phone)
		if err != nil {
			// Falha ao criar lead: continua sem lead (canal sem entidade CRM).
			logger.WarnContext(ctx, "openwa webhook: EnsureLeadForPhone failed, creating channel without lead",
				"tenant_id", tenantID,
				"phone", phone,
				"error", err.Error(),
			)
			leadID = ""
		}
	} else {
		logger.InfoContext(ctx, "openwa webhook: skipping lead creation for non-individual phone",
			"tenant_id", tenantID,
			"phone", phone,
		)
	}

	// 2. Criar canal ChannelTypeWhatsApp.
	ch := message.NewChannel(
		tenantID,
		"WhatsApp +"+phone,
		message.ChannelTypeWhatsApp,
		"system",
		[]string{}, // participantes internos: o frontend adiciona ao entrar na conversa
	)
	ch.ExternalProvider = "openwa"
	ch.ExternalSessionID = tenantID // sessionID no OpenWA = tenantID
	ch.ExternalPhone = phone

	if leadID != "" {
		ch.EntityType = "lead"
		ch.EntityID = leadID
	}

	// Injeta tenantID no contexto para o repo — CreateChannel exige tenantID no JSONB.
	ctxWithTenant := pkgcontext.WithTenantID(ctx, tenantID)
	if err := h.repo.CreateChannel(ctxWithTenant, ch); err != nil {
		return nil, err
	}

	logger.InfoContext(ctx, "openwa webhook: created new whatsapp channel",
		"tenant_id", tenantID,
		"channel_id", ch.ID,
		"phone", phone,
		"lead_id", leadID,
	)
	return ch, nil
}

// containsString verifica se slice contém um valor específico.
func containsString(slice []string, val string) bool {
	for _, s := range slice {
		if s == val {
			return true
		}
	}
	return false
}

// ─────────────── Shapes do payload OpenWA ───────────────

// openWAWebhookEvent é o payload POST que o OpenWA envia para o WEBHOOK_URL.
//
// Formato baseado na documentação do OpenWA (rmyndharis/OpenWA):
//
//	{
//	  "event": "message.received",
//	  "sessionId": "<tenantID>",
//	  "data": {
//	    "id": "BAE5...",
//	    "from": "5511999990000@s.whatsapp.net",
//	    "body": "Olá, tenho interesse no imóvel",
//	    "type": "text",
//	    "timestamp": 1700000000,
//	    "hasMedia": false
//	  }
//	}
type openWAWebhookEvent struct {
	Event     string         `json:"event"`
	SessionID string         `json:"sessionId"`
	Data      openWAMsgData  `json:"data"`
}

type openWAMsgData struct {
	ID        string                 `json:"id"`
	From      string                 `json:"from"`
	Body      string                 `json:"body"`
	Type      string                 `json:"type"`      // "text", "image", "video", "document", "audio"
	Timestamp int64                  `json:"timestamp"`
	HasMedia  bool                   `json:"hasMedia"`
	Extra     map[string]interface{} `json:"-"` // campos adicionais (status, etc)
}

// UnmarshalJSON captura campos extras não mapeados em Extra.
func (d *openWAMsgData) UnmarshalJSON(b []byte) error {
	type Alias openWAMsgData
	aux := &struct {
		*Alias
		Extra map[string]interface{} `json:",omitempty"`
	}{Alias: (*Alias)(d)}
	if err := json.Unmarshal(b, aux); err != nil {
		return err
	}
	// Captura campos extras via raw map para status de sessão
	var raw map[string]interface{}
	if err := json.Unmarshal(b, &raw); err == nil {
		d.Extra = raw
	}
	return nil
}
