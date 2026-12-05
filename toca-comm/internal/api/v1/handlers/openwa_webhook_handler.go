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
//  3. sessionId → tenantID resolvido via DB (session_uuid → tenant_id).
//     O OpenWA envia sessionId = UUID interno, mas o sistema usa "name" = tenantID.
//
//  4. phone extraído de from "5511999990000@s.whatsapp.net" → "5511999990000".
//
//  5. fromMe=true são ignorados (mensagens outbound já estão no painel).
//
//  6a. Canal existente: persistir mensagem no canal + broadcast Hub WebSocket.
//
//  6b. Canal novo: criar canal ChannelTypeWhatsApp + EnsureLeadForPhone no CRM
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
	sessionRepo  repository.WhatsAppSessionRepository // para resolver sessionUUID→tenantID
	// Fix S7: openWASvc permite persistir mudanças de status de sessão
	// vindas do webhook no banco de dados (não apenas broadcast WebSocket).
	openWASvc *service.OpenWAService
}

// NewOpenWAWebhookHandler — construtor.
//
// repo é necessário para GetChannelByExternalPhone e CreateChannel direto
// no JSONB (sem JWT de usuário no contexto — webhook é evento externo).
// msgService.Hub() é usado para broadcast WebSocket após salvar mensagem.
// leadService cria/busca o lead no CRM para números desconhecidos.
// crmClient busca dados completos do lead (nome, brokerID) para enriquecer a mensagem.
// inAppService envia notificação in-app ao operador assignado.
// sessionRepo resolve UUID interno do OpenWA → tenantID do sistema (pode ser nil).
func NewOpenWAWebhookHandler(
	repo repository.MessageRepository,
	msgService *service.MessageService,
	leadService *service.OpenWALeadService,
	crmClient *clients.CrmClient,
	inAppService *service.InAppNotificationService,
	sessionRepo repository.WhatsAppSessionRepository,
) *OpenWAWebhookHandler {
	return &OpenWAWebhookHandler{
		repo:         repo,
		msgService:   msgService,
		leadService:  leadService,
		crmClient:    crmClient,
		inAppService: inAppService,
		sessionRepo:  sessionRepo,
	}
}

// WithOpenWAService injeta o OpenWAService para persistir status de sessão
// vindos do webhook no banco de dados. Opcional (degradação silenciosa sem ele).
func (h *OpenWAWebhookHandler) WithOpenWAService(svc *service.OpenWAService) *OpenWAWebhookHandler {
	h.openWASvc = svc
	return h
}

// Receive godoc
// @Summary      Receive OpenWA webhook event
// @Description  Receives inbound webhook events from the OpenWA container (messages, session status changes). Always returns 200 OK to prevent retry loops from OpenWA. Authentication is done via X-API-Key header validated against OPENWA_WEBHOOK_SECRET.
// @Tags         whatsapp
// @Accept       json
// @Produce      json
// @Param        X-API-Key  header  string  true  "OpenWA webhook secret"
// @Success      200  "OK — event accepted"
// @Failure      400  "Bad request — invalid JSON payload"
// @Router       /webhooks/openwa [post]
// Receive — POST /api/v1/webhooks/openwa
//
// Sempre responde 200. Rejeita e dropa silenciosamente quando:
//   - Assinatura inválida (ou ausente em produção)
//   - Payload inválido / evento desconhecido
func (h *OpenWAWebhookHandler) Receive(c *gin.Context) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 4<<20)
	body, err := io.ReadAll(c.Request.Body)
	if err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			c.Status(http.StatusRequestEntityTooLarge)
			return
		}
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

	ctx := c.Request.Context()

	// Resolver tenantID real a partir do sessionId (UUID interno do OpenWA).
	// CRÍTICO: o OpenWA envia sessionId = UUID interno (ex: "b9336863-..."),
	// mas o sistema usa o "name" da sessão como tenantID (ex: "438fb2cd-...").
	tenantID := h.resolveTenantID(ctx, event)
	if tenantID != "" {
		// Propaga o tenant resolvido para o contexto (RLS do pool e clientes internos).
		ctx = pkgcontext.WithTenantID(ctx, tenantID)
		c.Request = c.Request.WithContext(ctx)
	}

	// session.status → emite evento WS para o frontend atualizar o card em tempo real.
	if event.Event == "session.status" {
		h.processSessionStatus(ctx, event, tenantID)
		c.Status(http.StatusOK)
		return
	}

	// Apenas mensagens recebidas interessam agora.
	if event.Event != "message.received" {
		logger.InfoContext(ctx, "openwa webhook: ignored event",
			"event", event.Event,
			"session_id", event.SessionID,
			"tenant_id", tenantID,
		)
		c.Status(http.StatusOK)
		return
	}

	// Filtrar mensagens outbound (fromMe=true) — enviadas pelo próprio tenant.
	// Sem este filtro, o painel duplicaria cada mensagem enviada pela UI.
	if event.Data.FromMe {
		logger.InfoContext(ctx, "openwa webhook: ignored outbound message (fromMe=true)",
			"session_id", event.SessionID,
			"message_id", event.Data.ID,
			"tenant_id", tenantID,
		)
		c.Status(http.StatusOK)
		return
	}

	if err := h.processInboundMessage(c, event, tenantID); err != nil {
		logger.WarnContext(ctx, "openwa webhook: processing error (message may be lost)",
			"error", err.Error(),
			"session_id", event.SessionID,
			"message_id", event.Data.ID,
			"tenant_id", tenantID,
		)
	}

	c.Status(http.StatusOK)
}

// resolveTenantID converte o sessionId enviado pelo OpenWA para o tenantID do sistema.
//
// O OpenWA usa dois identificadores de sessão:
//   - "id"   (UUID interno, ex: "b9336863-...") → enviado como "sessionId" no payload webhook
//   - "name" (tenantID do sistema, ex: "438fb2cd-...") → usado para criar a sessão
//
// Estratégia de resolução (em ordem de prioridade):
//  1. sessionRepo disponível → DB lookup obrigatório session_uuid → tenant_id
//     (nunca confia em sessionName quando há registro autoritativo no banco).
//  2. Sem sessionRepo (testes unitários sem banco) → usa event.SessionName.
func (h *OpenWAWebhookHandler) resolveTenantID(ctx context.Context, event openWAWebhookEvent) string {
	// 1. Quando o repositório de sessão está configurado, a associação validada
	//    no banco (session_uuid → tenant_id) é a única fonte confiável. Um payload
	//    com SessionID desconhecido ou divergente não pode redirecionar eventos
	//    para outro tenant manipulando sessionName.
	if h.sessionRepo != nil {
		if event.SessionID == "" {
			logger.WarnContext(ctx, "openwa webhook: missing session_id with sessionRepo active, dropping event")
			return ""
		}
		tenantID, err := h.sessionRepo.GetTenantIDBySessionUUID(ctx, event.SessionID)
		if err == nil && tenantID != "" {
			if event.SessionName != "" && event.SessionName != tenantID {
				logger.WarnContext(ctx, "openwa webhook: sessionName differs from DB tenant_id; using DB mapping",
					"session_id", event.SessionID,
					"session_name", event.SessionName,
					"db_tenant_id", tenantID,
				)
			}
			return tenantID
		}
		logger.WarnContext(ctx, "openwa webhook: session_uuid not found in DB, dropping event",
			"session_id", event.SessionID,
		)
		return ""
	}
	// 2. Sem sessionRepo (ambiente de teste isolado) → fallback para sessionName
	if event.SessionName != "" {
		return event.SessionName
	}
	if event.SessionID != "" {
		logger.WarnContext(ctx, "openwa webhook: no sessionRepo available, cannot resolve tenant",
			"session_id", event.SessionID,
		)
	}
	return ""
}

// processSessionStatus trata eventos session.status do OpenWA e emite WS
// para o frontend atualizar o card WhatsApp em tempo real (sem polling).
func (h *OpenWAWebhookHandler) processSessionStatus(ctx context.Context, event openWAWebhookEvent, tenantID string) {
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
		"raw_session_id", event.SessionID,
		"event", event.Event,
	)

	// Fix S7: persistir mudança de status no DB via OpenWAService.
	// UpdateSessionStatus recebe *clients.OpenWASession — construímos a struct
	// com o status extraído do evento. Sem o svc injetado → degradação silenciosa
	// (broadcast WebSocket ainda ocorre normalmente).
	if h.openWASvc != nil {
		if statusRaw, ok := event.Data.Extra["status"]; ok {
			if statusStr, ok := statusRaw.(string); ok && statusStr != "" {
				sess := &clients.OpenWASession{
					Status: clients.OpenWASessionStatus(statusStr),
				}
				h.openWASvc.UpdateSessionStatus(ctx, tenantID, sess)

				// P2-3: notificação in-app quando sessão desconecta inesperadamente.
				// Broadcast para todo o tenant (userID = "" → hub notifica todos).
				// ID idempotente: "whatsapp_disconnected:{tenantID}:{status}" evita
				// notificações duplicadas se o webhook reentrar.
				if h.inAppService != nil &&
					(statusStr == "disconnected" || statusStr == "failed") {
					idempotentID := "whatsapp_disconnected:" + tenantID + ":" + statusStr
					_, _ = h.inAppService.CreateIdempotent(
						ctx,
						idempotentID,
						tenantID,
						"", // userID vazio = broadcast para todos do tenant
						notification.InAppTypeSystem,
						notification.PriorityImportant,
						"WhatsApp desconectado",
						"Sua sessão WhatsApp foi desconectada. Acesse Configurações → Integrações para reconectar.",
						"/configuracoes",
						map[string]interface{}{
							"type":      "whatsapp_disconnected",
							"tenant_id": tenantID,
							"status":    statusStr,
						},
					)
				}
			}
		}
	}
}

// processInboundMessage trata um evento "message.received" do OpenWA.
func (h *OpenWAWebhookHandler) processInboundMessage(c *gin.Context, event openWAWebhookEvent, tenantID string) error {
	ctx := c.Request.Context()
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
			"tenant_id", tenantID,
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
	// Usar pushName do WhatsApp (nome do contato no dispositivo) como fallback
	if senderName == phone && event.Data.PushName != "" {
		senderName = event.Data.PushName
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
//	  "sessionId": "<UUID interno>",      ← ID interno (não o tenantID!)
//	  "sessionName": "<tenantID>",        ← "name" da sessão = tenantID (quando disponível)
//	  "data": {
//	    "id": "BAE5...",
//	    "from": "5511999990000@s.whatsapp.net",
//	    "body": "Olá, tenho interesse no imóvel",
//	    "type": "text",
//	    "timestamp": 1700000000,
//	    "hasMedia": false,
//	    "fromMe": false,                   ← true = outbound (ignorar)
//	    "sender": {"pushname": "Nome"}
//	  }
//	}
type openWAWebhookEvent struct {
	Event       string        `json:"event"`
	SessionID   string        `json:"sessionId"`   // UUID interno do OpenWA
	SessionName string        `json:"sessionName"` // "name" = tenantID (quando disponível)
	Data        openWAMsgData `json:"data"`
}

type openWAMsgData struct {
	ID        string                 `json:"id"`
	From      string                 `json:"from"`
	Body      string                 `json:"body"`
	Type      string                 `json:"type"`      // "text", "image", "video", "document", "audio"
	Timestamp int64                  `json:"timestamp"`
	HasMedia  bool                   `json:"hasMedia"`
	FromMe    bool                   `json:"fromMe"`    // true = mensagem outbound (enviada pelo tenant)
	PushName  string                 `json:"pushName"`  // nome do contato no dispositivo (campo direto)
	Sender    *openWASender          `json:"sender"`    // objeto sender com pushname
	Extra     map[string]interface{} `json:"-"`         // campos adicionais (status, etc)
}

// openWASender é o objeto "sender" dentro de data.
type openWASender struct {
	ID       string `json:"id"`
	PushName string `json:"pushname"`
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
	// Propaga pushName do sender para o campo direto se não vier no topo
	if d.PushName == "" && d.Sender != nil && d.Sender.PushName != "" {
		d.PushName = d.Sender.PushName
	}
	return nil
}
