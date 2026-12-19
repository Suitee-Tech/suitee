// Package handlers — OpenWAWebhookHandler processa mensagens inbound
// enviadas pelo OpenWA para a plataforma.
//
// Fluxo de roteamento:
//
//  1. POST /api/v1/webhooks/openwa — sem JWT (OpenWA envia sem auth header)
//     Protegido por HMAC-SHA256 com OPENWA_WEBHOOK_SECRET (X-OpenWA-Signature).
//
//  2. Eventos "message.received", "message.sent", "session.status" e
//     "session.authenticated" são processados; outros são ignorados
//     silenciosamente (200 sempre — evitar retry loop).
//
//  3. sessionId → tenantID resolvido via DB (session_uuid → tenant_id).
//     O OpenWA envia sessionId = UUID interno, mas o sistema usa "name" = tenantID.
//
//  4. phone extraído de from (inbound) ou to/chatId (outbound)
//     "5511999990000@s.whatsapp.net" → "5511999990000".
//
//  5. message.sent / fromMe=true são deduplicados contra ecos do painel
//     (external_id e fallback temporal de envio sem external_id) e mensagens
//     enviadas diretamente pelo aparelho são espelhadas como sender_id="openwa:self".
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
	"sync"
	"time"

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
	openWASvc       *service.OpenWAService
	financialClient *clients.FinancialClient
	chLockMu        sync.Mutex
	chLocks         map[string]*whKeyedMutex
}

type whKeyedMutex struct {
	mu   sync.Mutex
	refs int
}

func (h *OpenWAWebhookHandler) lockChannel(tenantID, channelPhone string) func() {
	key := tenantID + ":" + channelPhone
	h.chLockMu.Lock()
	if h.chLocks == nil {
		h.chLocks = make(map[string]*whKeyedMutex)
	}
	entry, ok := h.chLocks[key]
	if !ok {
		entry = &whKeyedMutex{}
		h.chLocks[key] = entry
	}
	entry.refs++
	h.chLockMu.Unlock()

	entry.mu.Lock()
	return func() {
		entry.mu.Unlock()
		h.chLockMu.Lock()
		entry.refs--
		if entry.refs == 0 {
			delete(h.chLocks, key)
		}
		h.chLockMu.Unlock()
	}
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

// WithFinancialClient injeta a checagem do recurso "whatsapp" (plano Pro) para
// impedir criação de canais/leads quando o tenant fez downgrade ou venceu.
func (h *OpenWAWebhookHandler) WithFinancialClient(c *clients.FinancialClient) *OpenWAWebhookHandler {
	h.financialClient = c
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
		// OpenWA envia HMAC-SHA256 no formato "sha256=<hex>".
		if !verifyWebhookSHA256Signature(secret, body, sig) {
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

	// session.status / session.authenticated → canonicaliza status, persiste
	// phone/pushName/ConnectedAt e emite WS para o frontend em tempo real.
	if event.Event == "session.status" || event.Event == "session.authenticated" {
		h.processSessionStatus(ctx, event, tenantID)
		c.Status(http.StatusOK)
		return
	}

	if event.Event != "message.received" && event.Event != "message.sent" {
		logger.InfoContext(ctx, "openwa webhook: ignored event",
			"event", event.Event,
			"session_id", event.SessionID,
			"tenant_id", tenantID,
		)
		c.Status(http.StatusOK)
		return
	}

	// Mensagens outbound (message.sent ou fromMe=true): deduplica ecos do painel
	// e espelha mensagens enviadas diretamente pelo aparelho WhatsApp.
	if event.Event == "message.sent" || event.Data.FromMe {
		if err := h.processOutboundMessage(c, event, tenantID); err != nil {
			logger.WarnContext(ctx, "openwa webhook: outbound sync error",
				"error", err.Error(),
				"session_id", event.SessionID,
				"message_id", event.Data.ID,
				"tenant_id", tenantID,
			)
		}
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

// processSessionStatus trata eventos session.status e session.authenticated do OpenWA,
// canonicaliza o estado (ex.: "ready" → "CONNECTED") e atualiza WS/DB/Redis.
func (h *OpenWAWebhookHandler) processSessionStatus(ctx context.Context, event openWAWebhookEvent, tenantID string) {
	if tenantID == "" {
		return
	}
	statusStr := strings.TrimSpace(event.Data.Status)
	if statusStr == "" {
		if raw, ok := event.Data.Extra["status"].(string); ok {
			statusStr = strings.TrimSpace(raw)
		}
	}
	if event.Event == "session.authenticated" && statusStr == "" {
		statusStr = "ready"
	}

	canonical := clients.NormalizeSessionStatus(statusStr)
	phone := strings.TrimSpace(event.Data.Phone)
	if phone == "" {
		if raw, ok := event.Data.Extra["phone"].(string); ok {
			phone = strings.TrimSpace(raw)
		}
	}
	pushName := strings.TrimSpace(event.Data.PushName)
	if pushName == "" {
		if raw, ok := event.Data.Extra["pushName"].(string); ok {
			pushName = strings.TrimSpace(raw)
		}
	}

	if h.msgService != nil {
		if hub := h.msgService.Hub(); hub != nil {
			payload := map[string]interface{}{
				"session_id": tenantID,
				"status":     string(canonical),
			}
			if phone != "" {
				payload["phone"] = phone
			}
			if pushName != "" {
				payload["push_name"] = pushName
			}
			hub.BroadcastEventToTenantInternal(tenantID, "whatsapp_session_changed", payload)
		}
	}
	logger.InfoContext(ctx, "openwa webhook: session status broadcast",
		"tenant_id", tenantID,
		"raw_session_id", event.SessionID,
		"event", event.Event,
		"status_raw", statusStr,
		"status_canonical", string(canonical),
	)

	if h.openWASvc != nil && (statusStr != "" || event.Event == "session.authenticated") {
		sess := &clients.OpenWASession{
			SessionID: tenantID,
			Status:    canonical,
			Phone:     phone,
			PushName:  pushName,
		}
		h.openWASvc.UpdateSessionStatus(ctx, tenantID, sess)
	}

	if h.inAppService != nil && statusStr != "" && canonical == clients.OpenWASessionStatusDisconnected {
		lowerRaw := strings.ToLower(statusStr)
		if lowerRaw == "disconnected" || lowerRaw == "failed" {
			idempotentID := "whatsapp_disconnected:" + tenantID + ":" + lowerRaw
			_, _ = h.inAppService.CreateIdempotent(
				ctx,
				idempotentID,
				tenantID,
				"",
				notification.InAppTypeSystem,
				notification.PriorityImportant,
				"WhatsApp desconectado",
				"Sua sessão WhatsApp foi desconectada. Acesse Configurações → Integrações para reconectar.",
				"/configuracoes",
				map[string]interface{}{
					"type":      "whatsapp_disconnected",
					"tenant_id": tenantID,
					"status":    string(canonical),
				},
			)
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
	if h.financialClient != nil {
		if planErr := h.financialClient.EnsureFeature(ctx, tenantID, "whatsapp"); planErr != nil {
			if _, denied := clients.AsPlanDeniedError(planErr); denied {
				logger.InfoContext(ctx, "openwa webhook: ignored inbound message because plan lacks whatsapp feature",
					"tenant_id", tenantID,
				)
				return nil
			}
		}
	}

	rawFrom := strings.TrimSpace(event.Data.From)
	if rawFrom == "" {
		rawFrom = strings.TrimSpace(event.Data.ChatID)
	}
	if rawFrom == "" {
		return nil
	}

	// Grupos (@g.us), newsletters (@newsletter) e status/broadcast (@broadcast) não
	// representam atendimentos 1-a-1 nem devem virar leads no CRM.
	kindLower := strings.ToLower(strings.TrimSpace(event.Data.Kind))
	if event.Data.IsGroup || event.Data.IsStatusBroadcast || clients.IsNonDirectWhatsAppJID(rawFrom) ||
		kindLower == "group" || kindLower == "newsletter" || kindLower == "broadcast" {
		logger.InfoContext(ctx, "openwa webhook: ignored non-direct chat event",
			"from", rawFrom,
			"kind", event.Data.Kind,
			"tenant_id", tenantID,
		)
		return nil
	}

	isLidSender := strings.HasSuffix(strings.ToLower(rawFrom), "@lid") || event.Data.IsLidSender
	phone := clients.ExtractPhoneFromWhatsAppID(rawFrom)
	phone = strings.TrimSpace(phone)

	if isLidSender && phone == "" {
		phone = h.resolveLidPhone(ctx, tenantID, rawFrom, event.Data)
	}

	channelPhone := phone
	hasRealPhone := phone != ""
	if !hasRealPhone && isLidSender {
		// Mantém o @lid como identificador de chat caso o engine não conheça o MSISDN,
		// sem enviá-lo como telefone para o CRM.
		channelPhone = rawFrom
	}
	if channelPhone == "" {
		logger.WarnContext(ctx, "openwa webhook: empty phone in event.data.from",
			"from", event.Data.From,
			"tenant_id", tenantID,
		)
		return nil
	}

	body := event.Data.Body
	if body == "" && event.Data.Type != "" && event.Data.Type != "text" {
		// Mídia sem legenda — fallback legível caso anexo também venha sem texto.
		body = "[" + event.Data.Type + "]"
	}

	// Busca canal existente pelo identificador externo (MSISDN ou @lid).
	ch, err := h.repo.GetChannelByExternalPhone(ctx, tenantID, channelPhone)
	if err != nil && !errors.Is(err, message.ErrChannelNotFound) {
		// Erro real de banco — aborta para evitar criar canal duplicado.
		return err
	}
	if ch == nil && hasRealPhone && isLidSender && rawFrom != "" && rawFrom != channelPhone {
		// Reaproveita canal @lid previamente criado se o OpenWA passou a resolver o MSISDN.
		lidCh, lidErr := h.repo.GetChannelByExternalPhone(ctx, tenantID, rawFrom)
		if lidErr != nil && !errors.Is(lidErr, message.ErrChannelNotFound) {
			return lidErr
		}
		if lidCh != nil {
			if _, upErr := h.repo.UpdateChannel(ctx, lidCh.ID, tenantID, map[string]interface{}{
				"external_phone": channelPhone,
			}); upErr == nil {
				lidCh.ExternalPhone = channelPhone
			}
			ch = lidCh
		}
	}

	// Busca dados completos do lead no CRM apenas quando temos telefone real.
	var lead *clients.LeadDTO
	if hasRealPhone && h.crmClient != nil {
		lead, _ = h.crmClient.FindLeadByPhone(ctx, tenantID, phone)
	}

	// Enriquece metadados do contato a partir do webhook (e GET /contacts best-effort).
	contactInfo := h.buildLeadContactInfo(ctx, tenantID, rawFrom, event.Data, body, true)
	bestContactName := contactInfo.BestDisplayName()

	isNewChannel := false
	if ch == nil {
		ch, err = h.ensureWhatsAppChannel(ctx, tenantID, channelPhone, hasRealPhone, contactInfo)
		if err != nil {
			return err
		}
		isNewChannel = true
		if lead == nil && hasRealPhone && h.crmClient != nil {
			lead, _ = h.crmClient.FindLeadByPhone(ctx, tenantID, phone)
		}
	}

	// Dedup antes de baixar/salvar anexo em retries do webhook.
	externalMsgID := strings.TrimSpace(event.Data.ID)
	if externalMsgID != "" {
		if saver, ok := h.repo.(repository.IdempotentMessageSaver); ok {
			exists, existsErr := saver.ExistsMessageByExternalID(ctx, tenantID, ch.ID, externalMsgID)
			if existsErr != nil {
				return existsErr
			}
			if exists {
				logger.InfoContext(ctx, "openwa webhook: duplicate inbound message ignored",
					"tenant_id", tenantID,
					"channel_id", ch.ID,
					"external_id", externalMsgID,
				)
				return nil
			}
		}
	}

	// Se o lead já existia com nome genérico ("Contato via WhatsApp") ou sem
	// source/company_name normalizados, tenta enriquecer sem sobrescrever edições.
	if lead != nil && hasRealPhone && h.leadService != nil {
		lead = h.leadService.EnrichLeadIfPlaceholder(ctx, tenantID, lead, phone, contactInfo)
	}

	// ── Enriquecimento: nome do remetente e participante ────────────────────

	// 1. Usar o nome real do lead como senderName (fallback: nome do WhatsApp ou telefone)
	senderName := channelPhone
	if lead != nil && lead.Name != "" && !strings.EqualFold(lead.Name, "Contato via WhatsApp") {
		senderName = lead.Name
	} else if bestContactName != "" {
		senderName = bestContactName
	} else if lead != nil && lead.Name != "" {
		senderName = lead.Name
	}

	// 2. Atualizar nome do canal para o nome real do lead ou do contato WhatsApp
	targetChannelName := ""
	if lead != nil && lead.Name != "" && !strings.EqualFold(lead.Name, "Contato via WhatsApp") {
		targetChannelName = lead.Name
	} else if bestContactName != "" {
		targetChannelName = bestContactName
	}
	if targetChannelName != "" {
		defaultName := "WhatsApp +" + channelPhone
		if ch.Name == defaultName || strings.EqualFold(ch.Name, "Contato via WhatsApp") {
			if _, updateErr := h.repo.UpdateChannel(ctx, ch.ID, tenantID, map[string]interface{}{
				"name": targetChannelName,
			}); updateErr == nil {
				ch.Name = targetChannelName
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

	// ── Persiste mídia inbound (quando disponível) ───────────────────────────
	var attachments []message.Attachment
	msgContentType := "text"
	if att := h.ingestInboundMedia(ctx, tenantID, ch.ID, rawFrom, event.Data); att != nil {
		attachments = append(attachments, *att)
		msgContentType = contentTypeFromMime(att.Type, event.Data.Type)
		if event.Data.Body == "" {
			body = att.Name
		}
	} else if event.Data.Type != "" && event.Data.Type != "text" {
		msgContentType = contentTypeFromEventType(event.Data.Type)
	}

	// ── Persiste a mensagem ─────────────────────────────────────────────────
	msg := message.NewMessage(ch.ID, tenantID, "openwa:"+channelPhone, senderName, body)
	msg.ExternalID = externalMsgID
	msg.ContentType = msgContentType
	if len(attachments) > 0 {
		msg.Attachments = attachments
	}

	if saver, ok := h.repo.(repository.IdempotentMessageSaver); ok {
		inserted, saveErr := saver.SaveMessageIfNew(ctx, msg)
		if saveErr != nil {
			return saveErr
		}
		if !inserted {
			logger.InfoContext(ctx, "openwa webhook: concurrent duplicate inbound message ignored",
				"tenant_id", tenantID,
				"channel_id", ch.ID,
				"external_id", externalMsgID,
			)
			return nil
		}
	} else if err := h.repo.SaveMessage(ctx, msg); err != nil {
		return err
	}

	// Atualiza last_message do canal.
	_ = h.repo.UpdateChannelLastMessage(ctx, tenantID, ch.ID, msg)

	// Quando entra mensagem inbound por webhook, a sessão OpenWA está conectada.
	if ch.SessionStatus == "" {
		ch.SessionStatus = string(clients.OpenWASessionStatusConnected)
	}

	// ── Broadcast WebSocket em tempo real ────────────────────────────────────
	if h.msgService != nil {
		if hub := h.msgService.Hub(); hub != nil {
			if isNewChannel {
				if len(ch.Participants) > 0 {
					hub.BroadcastEvent(tenantID, ch.Participants, "channel_created", ch)
					hub.BroadcastEventToRoles(tenantID, []string{"admin", "gestor", "operacoes"}, ch.Participants, "channel_created", ch)
				} else {
					hub.BroadcastEventToTenantInternal(tenantID, "channel_created", ch)
				}
			}
			if len(ch.Participants) > 0 {
				hub.BroadcastMessage(tenantID, ch.Participants, msg)
				hub.BroadcastEventToRoles(tenantID, []string{"admin", "gestor", "operacoes"}, ch.Participants, "new_message", msg)
			} else {
				hub.BroadcastEventToTenantInternal(tenantID, "new_message", msg)
			}
		}
	}

	// ── Notificação in-app ao operador assignado ─────────────────────────────
	if h.inAppService != nil && lead != nil && lead.AssignedBrokerID != "" {
		notifTitle := fmt.Sprintf("Nova mensagem WhatsApp de %s", senderName)
		notifContent := body
		if len(notifContent) > 100 {
			notifContent = notifContent[:97] + "..."
		}
		notifLink := "/mensagens?channel=" + ch.ID
		notifData := map[string]interface{}{
			"channel_id": ch.ID,
			"phone":      channelPhone,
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
		"phone", channelPhone,
		"sender_name", senderName,
		"message_id", msg.ID,
		"external_id", externalMsgID,
	)
	return nil
}

// processOutboundMessage trata eventos "message.sent" ou mensagens com fromMe=true.
// Deduplica ecos de mensagens enviadas pelo painel (via external_id ou janela
// temporal de 45s para envios sem external_id ainda gravado) e espelha mensagens
// enviadas diretamente pelo aparelho WhatsApp como sender_id="openwa:self".
func (h *OpenWAWebhookHandler) processOutboundMessage(c *gin.Context, event openWAWebhookEvent, tenantID string) error {
	ctx := c.Request.Context()
	if tenantID == "" || h.repo == nil {
		return nil
	}
	if h.financialClient != nil {
		if planErr := h.financialClient.EnsureFeature(ctx, tenantID, "whatsapp"); planErr != nil {
			if _, denied := clients.AsPlanDeniedError(planErr); denied {
				logger.InfoContext(ctx, "openwa webhook: ignored outbound message because plan lacks whatsapp feature",
					"tenant_id", tenantID,
				)
				return nil
			}
		}
	}

	rawTo := strings.TrimSpace(event.Data.To)
	if rawTo == "" {
		rawTo = strings.TrimSpace(event.Data.ChatID)
	}
	if rawTo == "" {
		rawTo = strings.TrimSpace(event.Data.From)
	}
	if rawTo == "" {
		return nil
	}

	kindLower := strings.ToLower(strings.TrimSpace(event.Data.Kind))
	if event.Data.IsGroup || event.Data.IsStatusBroadcast || clients.IsNonDirectWhatsAppJID(rawTo) ||
		kindLower == "group" || kindLower == "newsletter" || kindLower == "broadcast" {
		logger.InfoContext(ctx, "openwa webhook: ignored non-direct outbound chat event",
			"to", rawTo,
			"kind", event.Data.Kind,
			"tenant_id", tenantID,
		)
		return nil
	}

	isLidRecipient := strings.HasSuffix(strings.ToLower(rawTo), "@lid")
	phone := strings.TrimSpace(clients.ExtractPhoneFromWhatsAppID(rawTo))
	if isLidRecipient && phone == "" {
		phone = h.resolveLidPhone(ctx, tenantID, rawTo, event.Data)
	}

	channelPhone := phone
	hasRealPhone := phone != ""
	if !hasRealPhone && isLidRecipient {
		channelPhone = rawTo
	}
	if channelPhone == "" {
		return nil
	}

	body := event.Data.Body
	if body == "" && event.Data.Type != "" && event.Data.Type != "text" {
		body = "[" + event.Data.Type + "]"
	}

	ch, err := h.repo.GetChannelByExternalPhone(ctx, tenantID, channelPhone)
	if err != nil && !errors.Is(err, message.ErrChannelNotFound) {
		return err
	}
	if ch == nil && hasRealPhone && isLidRecipient && rawTo != channelPhone {
		lidCh, lidErr := h.repo.GetChannelByExternalPhone(ctx, tenantID, rawTo)
		if lidErr != nil && !errors.Is(lidErr, message.ErrChannelNotFound) {
			return lidErr
		}
		if lidCh != nil {
			if _, upErr := h.repo.UpdateChannel(ctx, lidCh.ID, tenantID, map[string]interface{}{
				"external_phone": channelPhone,
			}); upErr == nil {
				lidCh.ExternalPhone = channelPhone
			}
			ch = lidCh
		}
	}

	isNewChannel := false
	if ch == nil {
		// Em mensagens fromMe=true, data.pushName costuma ser o nome da própria
		// conta conectada (e não do destinatário), então não usamos pushName do evento.
		contactInfo := h.buildLeadContactInfo(ctx, tenantID, rawTo, event.Data, body, false)
		ch, err = h.ensureWhatsAppChannel(ctx, tenantID, channelPhone, hasRealPhone, contactInfo)
		if err != nil {
			return err
		}
		isNewChannel = true
	}

	externalMsgID := strings.TrimSpace(event.Data.ID)
	if externalMsgID != "" {
		if saver, ok := h.repo.(repository.IdempotentMessageSaver); ok {
			exists, existsErr := saver.ExistsMessageByExternalID(ctx, tenantID, ch.ID, externalMsgID)
			if existsErr != nil {
				return existsErr
			}
			if exists {
				logger.InfoContext(ctx, "openwa webhook: duplicate outbound message ignored (external_id)",
					"tenant_id", tenantID,
					"channel_id", ch.ID,
					"external_id", externalMsgID,
				)
				return nil
			}
		}
	}

	// Fallback anti-duplicação: se a mensagem veio do painel e o webhook chegou
	// antes da gravação do external_id (ou antes do rollout), apenas vincula o ID.
	if extUpdater, ok := h.repo.(repository.MessageExternalIDUpdater); ok && strings.TrimSpace(body) != "" {
		since := time.Now().Add(-45 * time.Second)
		matchedID, matchErr := extUpdater.FindRecentOutboundWithoutExternalID(ctx, tenantID, ch.ID, body, since)
		if matchErr == nil && matchedID != "" {
			if externalMsgID != "" {
				_ = extUpdater.UpdateMessageExternalID(ctx, matchedID, tenantID, externalMsgID)
			}
			logger.InfoContext(ctx, "openwa webhook: matched panel outbound echo, skipped mirror",
				"tenant_id", tenantID,
				"channel_id", ch.ID,
				"matched_message_id", matchedID,
				"external_id", externalMsgID,
			)
			return nil
		}
	}

	var attachments []message.Attachment
	msgContentType := "text"
	if att := h.ingestInboundMedia(ctx, tenantID, ch.ID, rawTo, event.Data); att != nil {
		attachments = append(attachments, *att)
		msgContentType = contentTypeFromMime(att.Type, event.Data.Type)
		if event.Data.Body == "" {
			body = att.Name
		}
	} else if event.Data.Type != "" && event.Data.Type != "text" {
		msgContentType = contentTypeFromEventType(event.Data.Type)
	}

	msg := message.NewMessage(ch.ID, tenantID, "openwa:self", "WhatsApp (aparelho)", body)
	msg.ExternalID = externalMsgID
	msg.DeliveryStatus = "sent"
	msg.ContentType = msgContentType
	if len(attachments) > 0 {
		msg.Attachments = attachments
	}

	if saver, ok := h.repo.(repository.IdempotentMessageSaver); ok {
		inserted, saveErr := saver.SaveMessageIfNew(ctx, msg)
		if saveErr != nil {
			return saveErr
		}
		if !inserted {
			return nil
		}
	} else if err := h.repo.SaveMessage(ctx, msg); err != nil {
		return err
	}

	_ = h.repo.UpdateChannelLastMessage(ctx, tenantID, ch.ID, msg)
	if ch.SessionStatus == "" {
		ch.SessionStatus = string(clients.OpenWASessionStatusConnected)
	}

	if h.msgService != nil {
		if hub := h.msgService.Hub(); hub != nil {
			if isNewChannel {
				if len(ch.Participants) > 0 {
					hub.BroadcastEvent(tenantID, ch.Participants, "channel_created", ch)
					hub.BroadcastEventToRoles(tenantID, []string{"admin", "gestor", "operacoes"}, ch.Participants, "channel_created", ch)
				} else {
					hub.BroadcastEventToTenantInternal(tenantID, "channel_created", ch)
				}
			}
			if len(ch.Participants) > 0 {
				hub.BroadcastMessage(tenantID, ch.Participants, msg)
				hub.BroadcastEventToRoles(tenantID, []string{"admin", "gestor", "operacoes"}, ch.Participants, "new_message", msg)
			} else {
				hub.BroadcastEventToTenantInternal(tenantID, "new_message", msg)
			}
		}
	}

	logger.InfoContext(ctx, "openwa webhook: phone-sent outbound message mirrored",
		"tenant_id", tenantID,
		"channel_id", ch.ID,
		"phone", channelPhone,
		"message_id", msg.ID,
		"external_id", externalMsgID,
	)
	return nil
}

func (h *OpenWAWebhookHandler) buildLeadContactInfo(ctx context.Context, tenantID, contactJID string, data openWAMsgData, body string, useEventFields bool) service.LeadContactInfo {
	info := service.LeadContactInfo{
		MessageBody: body,
		MessageType: data.Type,
	}
	if useEventFields {
		info.PushName = data.PushName
		if data.Contact != nil {
			info.Name = data.Contact.Name
			info.ShortName = data.Contact.ShortName
			info.VerifiedName = data.Contact.VerifiedName
			if data.Contact.PushName != "" && info.PushName == "" {
				info.PushName = data.Contact.PushName
			}
			info.IsBusiness = data.Contact.IsBusiness
			info.IsEnterprise = data.Contact.IsEnterprise
			info.AvatarURL = data.Contact.ProfilePicURL
		}
	}
	if h.openWASvc != nil && (info.BestDisplayName() == "" || (!info.IsBusiness && !info.IsEnterprise && info.VerifiedName == "") || info.AvatarURL == "") {
		lookupCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
		defer cancel()
		if fetched, err := h.openWASvc.GetContact(lookupCtx, tenantID, contactJID); err == nil && fetched != nil {
			if info.VerifiedName == "" {
				info.VerifiedName = fetched.VerifiedName
			}
			if info.Name == "" {
				info.Name = fetched.Name
			}
			if info.PushName == "" {
				info.PushName = fetched.PushName
			}
			if info.ShortName == "" {
				info.ShortName = fetched.ShortName
			}
			info.IsBusiness = info.IsBusiness || fetched.IsBusiness
			info.IsEnterprise = info.IsEnterprise || fetched.IsEnterprise
			if info.AvatarURL == "" {
				info.AvatarURL = fetched.ProfilePicURL
			}
		}
	}
	return info
}

func (h *OpenWAWebhookHandler) resolveLidPhone(ctx context.Context, tenantID, lidJID string, data openWAMsgData) string {
	for _, candidate := range []string{
		data.SenderPn,
		func() string {
			if data.Contact != nil {
				return data.Contact.Phone
			}
			return ""
		}(),
	} {
		if extracted := digitsOnlyPhone(clients.ExtractPhoneFromWhatsAppID(candidate)); len(extracted) >= 10 {
			return extracted
		}
	}
	if h.openWASvc != nil {
		if resolved, err := h.openWASvc.ResolveContactPhone(ctx, tenantID, lidJID); err == nil {
			if extracted := digitsOnlyPhone(clients.ExtractPhoneFromWhatsAppID(resolved)); len(extracted) >= 10 {
				return extracted
			}
		}
	}
	return ""
}

func digitsOnlyPhone(raw string) string {
	var b strings.Builder
	for _, r := range strings.TrimSpace(raw) {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func (h *OpenWAWebhookHandler) ingestInboundMedia(ctx context.Context, tenantID, channelID, rawFrom string, data openWAMsgData) *message.Attachment {
	if h.msgService == nil || (!data.HasMedia && data.Media == nil) {
		return nil
	}
	var rawBytes []byte
	var mimeType, filename string

	if data.Media != nil {
		mimeType = strings.TrimSpace(data.Media.Mimetype)
		filename = strings.TrimSpace(data.Media.Filename)
		if strings.TrimSpace(data.Media.Data) != "" {
			if dec, err := clients.DecodeBase64Payload(data.Media.Data); err == nil {
				rawBytes = dec
			} else {
				logger.WarnContext(ctx, "openwa webhook: failed to decode inline media base64",
					"channel_id", channelID, "error", err.Error())
			}
		}
	}

	if len(rawBytes) == 0 && h.openWASvc != nil && strings.TrimSpace(data.ID) != "" {
		chatID := strings.TrimSpace(data.ChatID)
		if chatID == "" {
			chatID = rawFrom
		}
		if fetched, fetchedMime, fetchedName, err := h.openWASvc.FetchMessageMedia(ctx, tenantID, chatID, data.ID); err == nil && len(fetched) > 0 {
			rawBytes = fetched
			if mimeType == "" {
				mimeType = fetchedMime
			}
			if filename == "" {
				filename = fetchedName
			}
		}
	}

	if len(rawBytes) == 0 {
		return nil
	}
	att, err := h.msgService.StoreInboundAttachment(ctx, tenantID, channelID, filename, mimeType, rawBytes)
	if err != nil {
		logger.WarnContext(ctx, "openwa webhook: failed to store inbound attachment",
			"channel_id", channelID, "filename", filename, "mimetype", mimeType, "error", err.Error())
		return nil
	}
	return att
}

func contentTypeFromMime(mimeType, fallbackEventType string) string {
	lower := strings.ToLower(strings.TrimSpace(mimeType))
	switch {
	case strings.HasPrefix(lower, "image/"):
		return "image"
	case strings.HasPrefix(lower, "video/"):
		return "video"
	case strings.HasPrefix(lower, "audio/"):
		return "audio"
	default:
		if fallbackEventType != "" && fallbackEventType != "text" {
			return contentTypeFromEventType(fallbackEventType)
		}
		return "file"
	}
}

func contentTypeFromEventType(eventType string) string {
	switch strings.ToLower(strings.TrimSpace(eventType)) {
	case "image", "sticker":
		return "image"
	case "video":
		return "video"
	case "audio", "ptt", "voice":
		return "audio"
	default:
		return "file"
	}
}

// ensureWhatsAppChannel cria canal (+ lead quando houver telefone real) para contato desconhecido.
// Serializa por (tenantID, channelPhone) e reconsulta o canal sob lock para evitar que
// mensagens simultâneas criem leads duplicados antes da colisão unique de canal.
func (h *OpenWAWebhookHandler) ensureWhatsAppChannel(ctx context.Context, tenantID, channelPhone string, hasRealPhone bool, contactInfo service.LeadContactInfo) (*message.Channel, error) {
	unlock := h.lockChannel(tenantID, channelPhone)
	defer unlock()

	ctxWithTenant := pkgcontext.WithTenantID(ctx, tenantID)
	if existing, err := h.repo.GetChannelByExternalPhone(ctxWithTenant, tenantID, channelPhone); err == nil && existing != nil {
		return existing, nil
	} else if err != nil && !errors.Is(err, message.ErrChannelNotFound) {
		return nil, err
	}

	var leadID string
	if hasRealPhone && !clients.IsNonDirectWhatsAppJID(channelPhone) && h.leadService != nil {
		var err error
		leadID, err = h.leadService.EnsureLeadForContact(ctx, tenantID, channelPhone, contactInfo)
		if err != nil {
			logger.WarnContext(ctx, "openwa webhook: EnsureLeadForContact failed, creating channel without lead",
				"tenant_id", tenantID,
				"phone", channelPhone,
				"error", err.Error(),
			)
			leadID = ""
		}
	}

	channelName := "WhatsApp +" + channelPhone
	if best := contactInfo.BestDisplayName(); best != "" {
		channelName = best
	}
	ch := message.NewChannel(
		tenantID,
		channelName,
		message.ChannelTypeWhatsApp,
		"system",
		[]string{},
	)
	ch.ExternalProvider = "openwa"
	ch.ExternalSessionID = tenantID
	ch.ExternalPhone = channelPhone

	if leadID != "" {
		ch.EntityType = "lead"
		ch.EntityID = leadID
	}

	if err := h.repo.CreateChannel(ctxWithTenant, ch); err != nil {
		if isUniqueConflictError(err) {
			if existing, findErr := h.repo.GetChannelByExternalPhone(ctxWithTenant, tenantID, channelPhone); findErr == nil && existing != nil {
				return existing, nil
			}
		}
		return nil, err
	}

	logger.InfoContext(ctx, "openwa webhook: created new whatsapp channel",
		"tenant_id", tenantID,
		"channel_id", ch.ID,
		"phone", channelPhone,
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

func isUniqueConflictError(err error) bool {
	if err == nil {
		return false
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "23505") || strings.Contains(msg, "duplicate key")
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
	ID                string                 `json:"id"`
	From              string                 `json:"from"`
	To                string                 `json:"to"`
	ChatID            string                 `json:"chatId"`
	Body              string                 `json:"body"`
	Type              string                 `json:"type"` // "text", "image", "video", "document", "audio"
	Timestamp         int64                  `json:"timestamp"`
	HasMedia          bool                   `json:"hasMedia"`
	FromMe            bool                   `json:"fromMe"` // true = mensagem outbound (enviada pelo tenant)
	IsGroup           bool                   `json:"isGroup"`
	Kind              string                 `json:"kind"`
	IsStatusBroadcast bool                   `json:"isStatusBroadcast"`
	IsLidSender       bool                   `json:"isLidSender"`
	SenderPn          string                 `json:"senderPn"`
	Status            string                 `json:"status"`
	Phone             string                 `json:"phone"`
	PushName          string                 `json:"pushName"` // nome do contato no dispositivo (campo direto)
	Contact           *openWAContact         `json:"contact"`  // payload OpenWA / Baileys (WEBHOOK_CONTACT_DETAILS)
	Contacts          []openWAContact        `json:"contacts"` // formato alternativo em array
	Sender            *openWASender          `json:"sender"`   // objeto sender com pushname
	Media             *openWAMedia           `json:"media"`    // payload de mídia (inline data/mimetype ou omitted)
	Extra             map[string]interface{} `json:"-"`        // campos adicionais (status, etc)
}

type openWAContact struct {
	PushName      string `json:"pushName"`
	Name          string `json:"name"`
	ShortName     string `json:"shortName"`
	VerifiedName  string `json:"verifiedName"`
	Phone         string `json:"phone"`
	IsBusiness    bool   `json:"isBusiness"`
	IsEnterprise  bool   `json:"isEnterprise"`
	IsMyContact   bool   `json:"isMyContact"`
	ProfilePicURL string `json:"profilePicUrl"`
}

type openWAMedia struct {
	Data      string `json:"data"`
	Mimetype  string `json:"mimetype"`
	Filename  string `json:"filename"`
	Size      int64  `json:"size"`
	SizeBytes int64  `json:"sizeBytes"`
	Omitted   bool   `json:"omitted"`
	URL       string `json:"url"`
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
	// Consolida contacts[0] quando contact não foi preenchido diretamente.
	if d.Contact == nil && len(d.Contacts) > 0 {
		first := d.Contacts[0]
		d.Contact = &first
	}
	// Propaga pushName de contact.verifiedName / contact.name / contact.pushName / contact.shortName / sender.pushname
	if d.PushName == "" && d.Contact != nil {
		switch {
		case d.Contact.VerifiedName != "":
			d.PushName = d.Contact.VerifiedName
		case d.Contact.Name != "":
			d.PushName = d.Contact.Name
		case d.Contact.PushName != "":
			d.PushName = d.Contact.PushName
		case d.Contact.ShortName != "":
			d.PushName = d.Contact.ShortName
		}
	}
	if d.PushName == "" && d.Sender != nil && d.Sender.PushName != "" {
		d.PushName = d.Sender.PushName
	}
	return nil
}
