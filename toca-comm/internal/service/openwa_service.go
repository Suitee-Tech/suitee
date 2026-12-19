// Package service — OpenWAService é a camada de orquestração sobre o
// clients.OpenWAClient para envio de mensagens e notificações WhatsApp via
// OpenWA (sessões isoladas por tenant, canal bidirecional).
//
// Multi-tenant:
//
//	sessionID no OpenWA = tenantID do sistema (mapeamento 1:1 deliberado).
//	O tenant configura via UI → escaneia QR → OpenWA cria a sessão.
//	Cada tenant tem isolamento total (seu número, seu histórico).
//
// Persistência DB:
//
//	GetSessionStatus: DB → se CONNECTED e fresh (<30s), retorna sem chamar OpenWA.
//	CreateSession: persiste no DB após criar no OpenWA (Upsert).
//	DeleteSession: limpa no DB após desconectar no OpenWA.
//
// Cache Redis:
//
//	Chave: "openwa:session:{tenantID}" (TTL 30s).
//	Reduz latência no polling do frontend (a cada 5s) evitando round-trips ao OpenWA.
//	DEL no DeleteSession garante que o status fica correto após desconexão.

package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/redis/go-redis/v9"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/metrics"
	"github.com/oginoino/toca/toca-comm/internal/domain/message"
	"github.com/oginoino/toca/toca-comm/internal/repository"
)

const (
	// openwaSessionCacheTTL — TTL do cache Redis para GetSessionStatus.
	// 30s = mesmo TTL do cache de permissões do core_client.
	// Aceita até 30s de defasagem de status (QR expira em ~20s — adequado).
	openwaSessionCacheTTL = 30 * time.Second

	// openwaSessionCachePrefix — prefixo da chave Redis.
	openwaSessionCachePrefix = "openwa:session:"
)

// defaultOpenWAWebhookEvents lista os eventos assinados no webhook por tenant.
// Inclui message.sent para sincronizar mensagens enviadas diretamente pelo
// aparelho WhatsApp (deduplicadas contra ecos do painel via external_id).
var defaultOpenWAWebhookEvents = []string{
	"message.received",
	"message.sent",
	"session.status",
	"session.authenticated",
}

// OpenWAService — dispatcher concreto sobre o OpenWA REST.
// Quando client é nil, todas as chamadas retornam ErrOpenWANotConfigured —
// permite ao caller fazer fallback sem verificação prévia.
type OpenWAService struct {
	client        *clients.OpenWAClient
	sessionRepo   repository.WhatsAppSessionRepository
	eventRepo     repository.WhatsAppSessionEventRepository
	redis         *redis.Client
	webhookSynced sync.Map // tenantID → bool (evita PUT repetido por processo)
}

// OpenWAServiceConfig — parametriza o construtor explícito (testes e main.go).
type OpenWAServiceConfig struct {
	Client      *clients.OpenWAClient
	SessionRepo repository.WhatsAppSessionRepository
	EventRepo   repository.WhatsAppSessionEventRepository
	Redis       *redis.Client // opcional; nil desabilita o cache Redis
}

// NewOpenWAService — construtor explícito para injeção em testes.
func NewOpenWAService(cfg OpenWAServiceConfig) *OpenWAService {
	return &OpenWAService{
		client:      cfg.Client,
		sessionRepo: cfg.SessionRepo,
		eventRepo:   cfg.EventRepo,
		redis:       cfg.Redis,
	}
}

// NewOpenWAServiceFromEnv tenta construir o service a partir das env vars.
//
// Retorna (nil, nil) quando OPENWA_BASE_URL não está configurado — sinal
// legítimo de "canal desligado neste ambiente" (dev sem OpenWA, tenant que
// ainda não configurou). Callers DEVEM verificar nil antes de usar.
//
// Retorna (nil, error) apenas quando há config parcial inconsistente —
// sinal de erro de deploy que deve parar o boot (log.Fatalf no main.go).
//
// Nota: sessionRepo e redis são injetados pós-construção via WithSessionRepo
// e WithRedis quando disponíveis (ver main.go).
func NewOpenWAServiceFromEnv() (*OpenWAService, error) {
	cl, err := clients.NewOpenWAClientFromEnv()
	if err != nil {
		if errors.Is(err, clients.ErrOpenWANotConfigured) {
			return nil, nil // canal desligado, não é erro
		}
		return nil, fmt.Errorf("openwa client init: %w", err)
	}
	return NewOpenWAService(OpenWAServiceConfig{Client: cl}), nil
}

// WithSessionRepo injeta o repositório de sessões (chamado no main.go após init).
func (s *OpenWAService) WithSessionRepo(repo repository.WhatsAppSessionRepository) *OpenWAService {
	s.sessionRepo = repo
	return s
}

// WithEventRepo injeta o repositório de eventos de sessão (histórico de auditoria).
func (s *OpenWAService) WithEventRepo(repo repository.WhatsAppSessionEventRepository) *OpenWAService {
	s.eventRepo = repo
	return s
}

// WithRedis injeta o cliente Redis para cache de sessão (chamado no main.go).
func (s *OpenWAService) WithRedis(client *redis.Client) *OpenWAService {
	s.redis = client
	return s
}

// IsConfigured reporta se o service tem um client real. Útil para o caller
// decidir entre usar OpenWA ou fallback (Meta/SMS/email).
func (s *OpenWAService) IsConfigured() bool {
	return s != nil && s.client != nil
}

// Send envia uma mensagem de texto via OpenWA para o número externo.
//
// tenantID é usado como sessionID no OpenWA (mapeamento 1:1 multi-tenant).
// toPhone aceita "+55...", "55...", "55...@s.whatsapp.net".
// body é o texto a enviar (sem limite de 160 chars como SMS).
//
// Falha com ErrOpenWASessionNotFound quando o tenant ainda não iniciou
// sessão (UI deve exibir CTA para escanear QR).
func (s *OpenWAService) Send(ctx context.Context, tenantID, toPhone, body string) (*clients.OpenWASendResult, error) {
	if !s.IsConfigured() {
		return nil, fmt.Errorf("%w: openwa service not configured", clients.ErrOpenWANotConfigured)
	}
	res, err := s.client.SendText(ctx, tenantID, toPhone, body)
	if err != nil {
		if errors.Is(err, clients.ErrOpenWASessionNotFound) {
			logger.WarnContext(ctx, "openwa.send: session not found, tenant must scan QR",
				"tenant_id", tenantID,
				"to_phone", toPhone,
			)
		}
		metrics.IncWhatsappMsgSent("error")
		return nil, fmt.Errorf("openwa send (tenant=%s to=%s): %w", tenantID, toPhone, err)
	}
	metrics.IncWhatsappMsgSent("success")
	logger.InfoContext(ctx, "openwa.send: ok",
		"tenant_id", tenantID,
		"message_id", res.MessageID,
		"to", res.To,
	)
	return res, nil
}

// SendMedia envia mídia (imagem, vídeo, documento) com legenda a partir de URL pública.
func (s *OpenWAService) SendMedia(ctx context.Context, tenantID, toPhone, mediaURL, caption string) (*clients.OpenWASendResult, error) {
	if !s.IsConfigured() {
		return nil, fmt.Errorf("%w: openwa service not configured", clients.ErrOpenWANotConfigured)
	}
	res, err := s.client.SendMedia(ctx, tenantID, toPhone, mediaURL, caption)
	if err != nil {
		metrics.IncWhatsappMsgSent("error")
		return nil, err
	}
	metrics.IncWhatsappMsgSent("success")
	return res, nil
}

// SendMediaRequest envia anexo/mídia estruturado (base64 ou URL + mimetype + filename)
// via endpoints tipados do OpenWA (/messages/send-{image,video,audio,document}).
func (s *OpenWAService) SendMediaRequest(ctx context.Context, tenantID, toPhone string, req clients.OpenWAMediaRequest) (*clients.OpenWASendResult, error) {
	if !s.IsConfigured() {
		return nil, fmt.Errorf("%w: openwa service not configured", clients.ErrOpenWANotConfigured)
	}
	res, err := s.client.SendMediaWithOptions(ctx, tenantID, toPhone, req)
	if err != nil {
		if errors.Is(err, clients.ErrOpenWASessionNotFound) {
			logger.WarnContext(ctx, "openwa.send_media: session not found, tenant must scan QR",
				"tenant_id", tenantID,
				"to_phone", toPhone,
			)
		}
		metrics.IncWhatsappMsgSent("error")
		return nil, fmt.Errorf("openwa send media (tenant=%s to=%s): %w", tenantID, toPhone, err)
	}
	metrics.IncWhatsappMsgSent("success")
	logger.InfoContext(ctx, "openwa.send_media: ok",
		"tenant_id", tenantID,
		"message_id", res.MessageID,
		"mimetype", req.Mimetype,
		"to", res.To,
	)
	return res, nil
}

// GetSessionStatus retorna o status da sessão OpenWA do tenant.
//
// Estratégia de leitura (cache-aside com fallback):
//  1. Redis cache (TTL 30s) — evita latência no polling do frontend (a cada 5s)
//  2. Chama OpenWA API para obter o status atual
//  3. Atualiza DB com novo status (Upsert)
//  4. Atualiza Redis cache com novo status
//
// Quando Redis e DB não estão disponíveis, funciona apenas com OpenWA (modo
// degradado sem persistência — idêntico ao comportamento anterior).
func (s *OpenWAService) GetSessionStatus(ctx context.Context, tenantID string) (*clients.OpenWASession, error) {
	if !s.IsConfigured() {
		return nil, fmt.Errorf("%w: openwa service not configured", clients.ErrOpenWANotConfigured)
	}

	// 1. Tentar Redis cache (rápido, sem I/O de rede para o OpenWA).
	if s.redis != nil {
		if cached := s.getSessionCache(ctx, tenantID); cached != nil {
			return cached, nil
		}
	}

	// 2. Chamar OpenWA API.
	sess, err := s.client.GetSessionStatus(ctx, tenantID)
	if err != nil {
		return nil, err
	}

	// 3. Persistir no DB (best-effort — falha não bloqueia retorno).
	// Enriquece a resposta com campos temporais do DB (connected_at, disconnected_at, updated_at)
	// que o OpenWA não retorna diretamente.
	if s.sessionRepo != nil {
		s.persistSessionStatus(ctx, tenantID, sess)
		// Enriquecer com campos temporais do DB
		if dbSess, dbErr := s.sessionRepo.GetByTenantID(ctx, tenantID); dbErr == nil {
			sess.ConnectedAt = dbSess.ConnectedAt
			sess.DisconnectedAt = dbSess.DisconnectedAt
			ua := dbSess.UpdatedAt
			sess.UpdatedAt = &ua
		}
	}

	// 4. Atualizar cache Redis apenas quando CONNECTED (best-effort).
	// Estados transitórios (QR_REQUIRED / LOADING / DISCONNECTED) NÃO devem ser
	// cacheados no Redis porque Fix S1 omite qr_code do cache — cachear QR_REQUIRED
	// faria o polling retornar qr_code vazio pelos próximos 30s e apagar o QR da tela.
	if s.redis != nil {
		if sess.Status == clients.OpenWASessionStatusConnected {
			s.setSessionCache(ctx, tenantID, sess)
		} else {
			s.deleteSessionCache(ctx, tenantID)
		}
	}

	// Garante que sessões já conectadas antes do deploy recebam novos eventos
	// (ex.: message.sent) sem obrigar novo pareamento por QR Code.
	if sess.Status == clients.OpenWASessionStatusConnected && strings.TrimSpace(os.Getenv("OPENWA_WEBHOOK_URL")) != "" {
		s.EnsureWebhook(ctx, tenantID)
	}

	return sess, nil
}

// CreateSession inicia (ou reinicia) a sessão OpenWA do tenant.
// A resposta pode incluir QRCode quando o tenant precisa escanear.
// Após criar/iniciar a sessão, registra automaticamente o webhook inbound
// configurado em OPENWA_WEBHOOK_URL e OPENWA_WEBHOOK_SECRET.
func (s *OpenWAService) CreateSession(ctx context.Context, tenantID string) (*clients.OpenWASession, error) {
	if !s.IsConfigured() {
		return nil, fmt.Errorf("%w: openwa service not configured", clients.ErrOpenWANotConfigured)
	}
	sess, err := s.client.CreateSession(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	logger.InfoContext(ctx, "openwa.create_session",
		"tenant_id", tenantID,
		"status", string(sess.Status),
		"has_qr", sess.QRCode != "",
	)

	// Registrar webhook inbound/outbound automaticamente após criar a sessão.
	// Falha não-bloqueante: a sessão funciona para outbound mesmo sem webhook.
	webhookID, webhookOK := s.registerWebhook(ctx, tenantID, "openwa.create_session")
	if webhookOK {
		s.webhookSynced.Store(tenantID, true)
	} else {
		s.webhookSynced.Delete(tenantID)
	}

	// Persistir no DB (best-effort).
	if s.sessionRepo != nil {
		s.upsertSessionDB(ctx, tenantID, sess, webhookID)
	}

	// Invalidar cache Redis para forçar leitura do OpenWA na próxima chamada.
	if s.redis != nil {
		s.deleteSessionCache(ctx, tenantID)
	}

	return sess, nil
}

// DeleteSession desconecta e remove a sessão do tenant do OpenWA.
func (s *OpenWAService) DeleteSession(ctx context.Context, tenantID string) error {
	if !s.IsConfigured() {
		return fmt.Errorf("%w: openwa service not configured", clients.ErrOpenWANotConfigured)
	}
	deleteErr := s.client.DeleteSession(ctx, tenantID)
	if deleteErr != nil && !errors.Is(deleteErr, clients.ErrOpenWASessionNotFound) {
		return deleteErr
	}

	// Remover do DB (best-effort — falha não bloqueia retorno).
	var prevStatus string
	if s.sessionRepo != nil {
		if prev, prevErr := s.sessionRepo.GetByTenantID(ctx, tenantID); prevErr == nil && prev != nil {
			prevStatus = prev.Status
		}
		if err := s.sessionRepo.Delete(ctx, tenantID); err != nil {
			logger.WarnContext(ctx, "openwa.delete_session: db delete failed",
				"tenant_id", tenantID,
				"error", err.Error(),
			)
		}
	}

	s.syncConnectedGauge(ctx, prevStatus, string(clients.OpenWASessionStatusDisconnected))
	// Registrar evento de deleção (best-effort).
	s.recordEvent(ctx, tenantID, message.WhatsAppSessionEventDeleted, "DISCONNECTED", "", nil)

	// Invalidar cache Redis e marcação de webhook sincronizado.
	s.webhookSynced.Delete(tenantID)
	if s.redis != nil {
		s.deleteSessionCache(ctx, tenantID)
	}

	return deleteErr
}

// BaseURL retorna a URL base do OpenWA configurada (para logs/healthcheck).
// B2: delega ao campo armazenado no client em vez de re-ler a env var.
func (s *OpenWAService) BaseURL() string {
	if !s.IsConfigured() {
		return ""
	}
	// B2: usar campo armazenado no client em vez de re-ler env var.
	return s.client.BaseURL()
}

// UpdateSessionStatus persiste uma atualização de status recebida via webhook
// (session.status / session.authenticated). Chamado pelo OpenWAWebhookHandler.
func (s *OpenWAService) UpdateSessionStatus(ctx context.Context, tenantID string, sess *clients.OpenWASession) {
	if sess == nil {
		return
	}
	// Garante status canônico (ex.: "ready" → "CONNECTED") antes de persistir
	// ConnectedAt, eventos de auditoria e cache Redis.
	sess.Status = clients.NormalizeSessionStatus(string(sess.Status))
	if s.sessionRepo != nil {
		s.persistSessionStatus(ctx, tenantID, sess)
	}
	if s.redis != nil {
		if sess.Status == clients.OpenWASessionStatusConnected {
			s.setSessionCache(ctx, tenantID, sess)
		} else {
			// Qualquer estado não-conectado invalida o cache para forçar
			// re-leitura (QR expirado, desconectado, etc.).
			s.deleteSessionCache(ctx, tenantID)
		}
	}
	if sess.Status == clients.OpenWASessionStatusConnected && strings.TrimSpace(os.Getenv("OPENWA_WEBHOOK_URL")) != "" {
		s.EnsureWebhook(ctx, tenantID)
	}
}

// EnsureWebhook sincroniza de forma idempotente (uma vez por tenant por processo)
// os eventos do webhook no OpenWA — garante que sessões já conectadas recebam
// message.sent sem exigir novo scan de QR Code.
func (s *OpenWAService) EnsureWebhook(ctx context.Context, tenantID string) {
	if !s.IsConfigured() || tenantID == "" {
		return
	}
	if _, loaded := s.webhookSynced.LoadOrStore(tenantID, true); loaded {
		return
	}
	syncCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	if _, ok := s.registerWebhook(syncCtx, tenantID, "openwa.ensure_webhook"); !ok {
		s.webhookSynced.Delete(tenantID)
	}
}

func (s *OpenWAService) registerWebhook(ctx context.Context, tenantID, logPrefix string) (string, bool) {
	webhookURL := os.Getenv("OPENWA_WEBHOOK_URL")
	if webhookURL == "" {
		// fallback para o endereço interno padrão do compose
		webhookURL = "http://toca-comm:8086/api/v1/webhooks/openwa"
	}
	webhookSecret := os.Getenv("OPENWA_WEBHOOK_SECRET")
	webhookID, registerErr := s.client.RegisterWebhook(ctx, tenantID, webhookURL, webhookSecret, defaultOpenWAWebhookEvents)
	if registerErr != nil {
		logger.WarnContext(ctx, logPrefix+": webhook registration failed",
			"tenant_id", tenantID,
			"webhook_url", webhookURL,
			"error", registerErr.Error(),
		)
		return "", false
	}
	logger.InfoContext(ctx, logPrefix+": webhook registered",
		"tenant_id", tenantID,
		"webhook_url", webhookURL,
		"webhook_id", webhookID,
	)
	return webhookID, true
}

// GetContact busca metadados enriquecidos do contato no OpenWA (best-effort).
func (s *OpenWAService) GetContact(ctx context.Context, tenantID, contactID string) (*clients.OpenWAContact, error) {
	if !s.IsConfigured() {
		return nil, nil
	}
	return s.client.GetContact(ctx, tenantID, contactID)
}

// ResolveContactPhone resolve um JID @lid para telefone MSISDN na sessão do tenant.
func (s *OpenWAService) ResolveContactPhone(ctx context.Context, tenantID, contactID string) (string, error) {
	if !s.IsConfigured() {
		return "", nil
	}
	return s.client.ResolveContactPhone(ctx, tenantID, contactID)
}

// FetchMessageMedia baixa bytes/mimetype/filename de uma mensagem com inlineMedia=true.
func (s *OpenWAService) FetchMessageMedia(ctx context.Context, tenantID, chatID, waMessageID string) ([]byte, string, string, error) {
	if !s.IsConfigured() {
		return nil, "", "", clients.ErrOpenWANotConfigured
	}
	return s.client.FetchMessageMedia(ctx, tenantID, chatID, waMessageID)
}

// --- helpers internos ---

// ListSessionEvents retorna o histórico paginado de eventos de sessão do tenant.
// Delega ao eventRepo; retorna slice vazio quando o repo não está disponível.
func (s *OpenWAService) ListSessionEvents(ctx context.Context, tenantID string, limit, offset int) ([]*message.WhatsAppSessionEvent, error) {
	if s.eventRepo == nil {
		return []*message.WhatsAppSessionEvent{}, nil
	}
	return s.eventRepo.ListByTenant(ctx, tenantID, limit, offset)
}

// recordEvent registra um evento de auditoria de sessão (best-effort).
// Falha silenciosa — auditoria não bloqueia o fluxo principal.
func (s *OpenWAService) recordEvent(ctx context.Context, tenantID, eventType, statusRaw, phone string, metadata map[string]any) {
	// Atualizar contador de eventos Prometheus (best-effort, sem I/O).
	metrics.IncWhatsappSessionEvent(eventType)

	if s.eventRepo == nil {
		return
	}
	ev := &message.WhatsAppSessionEvent{
		TenantID:   tenantID,
		SessionID:  tenantID, // 1:1 no modelo atual
		EventType:  eventType,
		StatusRaw:  statusRaw,
		Phone:      phone,
		OccurredAt: time.Now().UTC(),
		Metadata:   metadata,
	}
	if err := s.eventRepo.Insert(ctx, ev); err != nil {
		logger.WarnContext(ctx, "openwa: failed to record session event",
			"tenant_id", tenantID,
			"event_type", eventType,
			"error", err.Error(),
		)
	}
}

// sessionCacheEntry é o payload serializado no Redis.
// Nota de segurança (S1): QRCode NÃO é cacheado — evita exposição em caso
// de vazamento de credenciais Redis. QR é buscado diretamente do OpenWA.
type sessionCacheEntry struct {
	Status   string `json:"status"`
	Phone    string `json:"phone"`
	PushName string `json:"push_name"`
}

func (s *OpenWAService) cacheKey(tenantID string) string {
	return openwaSessionCachePrefix + tenantID
}

// getSessionCache tenta ler o status cacheado no Redis.
// Retorna nil em qualquer erro (cache miss é ok).
func (s *OpenWAService) getSessionCache(ctx context.Context, tenantID string) *clients.OpenWASession {
	raw, err := s.redis.Get(ctx, s.cacheKey(tenantID)).Bytes()
	if err != nil {
		return nil // cache miss ou Redis offline — ignorar
	}
	var entry sessionCacheEntry
	if err := json.Unmarshal(raw, &entry); err != nil {
		return nil
	}
	// Fix S1: QRCode não é cacheado — retornado como "" do cache.
	// O caller deve buscar diretamente do OpenWA quando precisar do QR.
	return &clients.OpenWASession{
		Status:   clients.OpenWASessionStatus(entry.Status),
		Phone:    entry.Phone,
		PushName: entry.PushName,
	}
}

// setSessionCache grava o status no Redis com TTL configurado.
// Falha silenciosa — cache é best-effort.
func (s *OpenWAService) setSessionCache(ctx context.Context, tenantID string, sess *clients.OpenWASession) {
	// Fix S1: QRCode excluído do cache (ver sessionCacheEntry).
	entry := sessionCacheEntry{
		Status:   string(sess.Status),
		Phone:    sess.Phone,
		PushName: sess.PushName,
	}
	raw, err := json.Marshal(entry)
	if err != nil {
		return
	}
	_ = s.redis.Set(ctx, s.cacheKey(tenantID), raw, openwaSessionCacheTTL).Err()
}

// deleteSessionCache remove a chave do Redis (desconexão ou status de erro).
func (s *OpenWAService) deleteSessionCache(ctx context.Context, tenantID string) {
	_ = s.redis.Del(ctx, s.cacheKey(tenantID)).Err()
}

func (s *OpenWAService) syncConnectedGauge(ctx context.Context, prevStatus, newStatus string) {
	if s.sessionRepo != nil {
		if counter, ok := s.sessionRepo.(repository.WhatsAppSessionCounter); ok {
			if cnt, err := counter.CountConnected(ctx); err == nil {
				metrics.SetWhatsappSessionsConnectedCount(cnt)
				return
			}
		}
	}
	wasConnected := prevStatus == string(clients.OpenWASessionStatusConnected)
	nowConnected := newStatus == string(clients.OpenWASessionStatusConnected)
	if !wasConnected && nowConnected {
		metrics.SetWhatsappSessionsConnected(1)
	} else if wasConnected && !nowConnected {
		metrics.SetWhatsappSessionsConnected(-1)
	}
}

// persistSessionStatus salva/atualiza o status no DB.
// Preserva o session_uuid existente (não sobrescreve com vazio).
func (s *OpenWAService) persistSessionStatus(ctx context.Context, tenantID string, sess *clients.OpenWASession) {
	var prevStatus string
	if prev, err := s.sessionRepo.GetByTenantID(ctx, tenantID); err == nil && prev != nil {
			prevStatus = prev.Status
	}

	dbSess := sessionToDBModel(tenantID, sess, "")
	if err := s.sessionRepo.Upsert(ctx, dbSess); err != nil {
		logger.WarnContext(ctx, "openwa: db persist session failed",
			"tenant_id", tenantID,
			"error", err.Error(),
		)
	}
	if prevStatus == string(sess.Status) {
		return
	}
	s.syncConnectedGauge(ctx, prevStatus, string(sess.Status))
	// Registrar evento de auditoria apenas quando houve transição real de estado.
	eventType := message.SessionStatusToEventType(string(sess.Status))
	if eventType != "" {
		s.recordEvent(ctx, tenantID, eventType, string(sess.Status), sess.Phone, map[string]any{
			"push_name": sess.PushName,
		})
	}
}

// upsertSessionDB salva a sessão recém-criada no DB incluindo session_uuid e webhook_id.
// O session_uuid (ID interno do OpenWA) é necessário para resolver eventos webhook
// que usam o ID interno como "sessionId" em vez do "name" (tenantID).
func (s *OpenWAService) upsertSessionDB(ctx context.Context, tenantID string, sess *clients.OpenWASession, webhookID string) {
	dbSess := sessionToDBModel(tenantID, sess, webhookID)
	if err := s.sessionRepo.Upsert(ctx, dbSess); err != nil {
		logger.WarnContext(ctx, "openwa: db upsert session failed on create",
			"tenant_id", tenantID,
			"session_uuid", sess.InternalUUID,
			"error", err.Error(),
		)
	}
}

// sessionToDBModel converte OpenWASession → message.WhatsAppSession para persistência.
// Centraliza o mapeamento de campos para evitar duplicação entre persistSessionStatus
// e upsertSessionDB. Passe webhookID vazio quando não aplicável.
func sessionToDBModel(tenantID string, sess *clients.OpenWASession, webhookID string) *message.WhatsAppSession {
	dbSess := &message.WhatsAppSession{
		TenantID:    tenantID,
		SessionUUID: sess.InternalUUID, // pode ser vazio para GetSessionStatus — não sobrescreve via SQL COALESCE
		Phone:       sess.Phone,
		PushName:    sess.PushName,
		Status:      string(sess.Status),
		WebhookID:   webhookID,
	}
	// C1: usar constante tipada em vez de literal "CONNECTED".
	if sess.Status == clients.OpenWASessionStatusConnected {
		now := time.Now()
		dbSess.ConnectedAt = &now
	}
	return dbSess
}
