// Package service — OpenWAService é a camada de orquestração sobre o
// clients.OpenWAClient para envio de mensagens WhatsApp via OpenWA
// (sessões por tenant, bidirecional).
//
// Relação com WhatsAppService (Meta Cloud API):
//   - WhatsAppService → notificações outbound corporativas (templates aprovados,
//     número único da plataforma). Unidirecional, sem histórico de conversa.
//   - OpenWAService → conversação bidirecional por tenant (cliente conecta o
//     próprio número via QR). Texto livre na janela de 24h.
//
// Multi-tenant:
//
//	sessionID no OpenWA = tenantID do sistema (mapeamento 1:1 deliberado).
//	O tenant configura via UI → escaneia QR → OpenWA cria a sessão.
//	Cada tenant tem isolamento total (seu número, seu histórico).

package service

import (
	"context"
	"errors"
	"fmt"
	"os"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/logger"
)

// OpenWAService — dispatcher concreto sobre o OpenWA REST.
// Quando client é nil, todas as chamadas retornam ErrOpenWANotConfigured —
// permite ao caller fazer fallback sem verificação prévia.
type OpenWAService struct {
	client *clients.OpenWAClient
}

// OpenWAServiceConfig — parametriza o construtor explícito (testes).
type OpenWAServiceConfig struct {
	Client *clients.OpenWAClient
}

// NewOpenWAService — construtor explícito para injeção em testes.
func NewOpenWAService(cfg OpenWAServiceConfig) *OpenWAService {
	return &OpenWAService{client: cfg.Client}
}

// NewOpenWAServiceFromEnv tenta construir o service a partir das env vars.
//
// Retorna (nil, nil) quando OPENWA_BASE_URL não está configurado — sinal
// legítimo de "canal desligado neste ambiente" (dev sem OpenWA, tenant que
// ainda não configurou). Callers DEVEM verificar nil antes de usar.
//
// Retorna (nil, error) apenas quando há config parcial inconsistente —
// sinal de erro de deploy que deve parar o boot (log.Fatalf no main.go).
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
		return nil, fmt.Errorf("openwa send (tenant=%s to=%s): %w", tenantID, toPhone, err)
	}
	logger.InfoContext(ctx, "openwa.send: ok",
		"tenant_id", tenantID,
		"message_id", res.MessageID,
		"to", res.To,
	)
	return res, nil
}

// SendMedia envia mídia (imagem, vídeo, documento) com legenda.
//
// mediaURL deve ser uma URL publicamente acessível pelo container OpenWA.
func (s *OpenWAService) SendMedia(ctx context.Context, tenantID, toPhone, mediaURL, caption string) (*clients.OpenWASendResult, error) {
	if !s.IsConfigured() {
		return nil, fmt.Errorf("%w: openwa service not configured", clients.ErrOpenWANotConfigured)
	}
	return s.client.SendMedia(ctx, tenantID, toPhone, mediaURL, caption)
}

// GetSessionStatus retorna o status da sessão OpenWA do tenant.
func (s *OpenWAService) GetSessionStatus(ctx context.Context, tenantID string) (*clients.OpenWASession, error) {
	if !s.IsConfigured() {
		return nil, fmt.Errorf("%w: openwa service not configured", clients.ErrOpenWANotConfigured)
	}
	return s.client.GetSessionStatus(ctx, tenantID)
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

	// Registrar webhook inbound automaticamente após criar a sessão.
	// Falha não-bloqueante: a sessão funciona para outbound mesmo sem webhook.
	webhookURL := os.Getenv("OPENWA_WEBHOOK_URL")
	if webhookURL == "" {
		// fallback para o endereço interno padrão do compose
		webhookURL = "http://toca-comm:8086/api/v1/webhooks/openwa"
	}
	webhookSecret := os.Getenv("OPENWA_WEBHOOK_SECRET")
	if webhookSecret == "" {
		webhookSecret = os.Getenv("OPENWA_WEBHOOK_SECRET")
	}
	if registerErr := s.client.RegisterWebhook(ctx, tenantID, webhookURL, webhookSecret, []string{
		"message.received",
		"session.status",
	}); registerErr != nil {
		logger.WarnContext(ctx, "openwa.create_session: webhook registration failed (inbound disabled)",
			"tenant_id", tenantID,
			"webhook_url", webhookURL,
			"error", registerErr.Error(),
		)
	} else {
		logger.InfoContext(ctx, "openwa.create_session: webhook registered",
			"tenant_id", tenantID,
			"webhook_url", webhookURL,
		)
	}

	return sess, nil
}

// DeleteSession desconecta e remove a sessão do tenant do OpenWA.
func (s *OpenWAService) DeleteSession(ctx context.Context, tenantID string) error {
	if !s.IsConfigured() {
		return fmt.Errorf("%w: openwa service not configured", clients.ErrOpenWANotConfigured)
	}
	return s.client.DeleteSession(ctx, tenantID)
}

// BaseURL retorna a URL base do OpenWA configurada (para logs/healthcheck).
func (s *OpenWAService) BaseURL() string {
	if !s.IsConfigured() {
		return ""
	}
	return os.Getenv("OPENWA_BASE_URL")
}
