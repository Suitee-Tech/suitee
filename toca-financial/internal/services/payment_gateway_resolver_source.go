package services

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"
	"time"

	gc "github.com/oginoino/toca/toca-financial/internal/domain/gatewayconfig"
	"github.com/oginoino/toca/toca-financial/internal/providers"
	"github.com/oginoino/toca/toca-financial/internal/repositories"
)

// PaymentGatewayResolverSource adapts PaymentGatewayRepository + Cipher into
// providers.GatewayConfigSource so GatewayResolver loads and decrypts tenant
// payment gateways on demand with bounded TTL caching and invalidation.
type PaymentGatewayResolverSource struct {
	repo   *repositories.PaymentGatewayRepository
	cipher *gc.Cipher
	now    func() time.Time
}

func NewPaymentGatewayResolverSource(repo *repositories.PaymentGatewayRepository, cipher *gc.Cipher) *PaymentGatewayResolverSource {
	return &PaymentGatewayResolverSource{
		repo:   repo,
		cipher: cipher,
		now:    time.Now,
	}
}

func (s *PaymentGatewayResolverSource) LoadDefault(ctx context.Context, tenantID, environment string) (*providers.ResolvedGateway, error) {
	if s == nil || s.repo == nil {
		return nil, providers.ErrGatewayNotConfigured
	}
	cfg, err := s.repo.GetDefault(ctx, tenantID, gc.Environment(environment))
	if err != nil {
		if errors.Is(err, gc.ErrNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return s.hydrate(cfg)
}

func (s *PaymentGatewayResolverSource) LoadByID(ctx context.Context, tenantID, configID string) (*providers.ResolvedGateway, error) {
	if s == nil || s.repo == nil {
		return nil, providers.ErrGatewayNotConfigured
	}
	cfg, err := s.repo.GetByID(ctx, tenantID, configID)
	if err != nil {
		if errors.Is(err, gc.ErrNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return s.hydrate(cfg)
}

func (s *PaymentGatewayResolverSource) LoadByWebhookKeyHash(ctx context.Context, keyHash string) (*providers.ResolvedGateway, error) {
	if s == nil || s.repo == nil {
		return nil, providers.ErrGatewayNotConfigured
	}
	cfg, _, err := s.repo.GetByWebhookKeyHash(ctx, keyHash, s.now().UTC())
	if err != nil {
		if errors.Is(err, gc.ErrNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return s.hydrate(cfg)
}

func (s *PaymentGatewayResolverSource) hydrate(cfg *gc.Config) (*providers.ResolvedGateway, error) {
	if cfg == nil {
		return nil, nil
	}
	if s.cipher == nil {
		return nil, gc.ErrCryptoKeyMissing
	}
	var apiKey, webhookSecret, webhookKey string
	var err error
	if cfg.APIKeyEnc != "" {
		apiKey, _, err = s.cipher.DecryptField(cfg.TenantID, cfg.ID, cfg.Provider, cfg.Environment, gc.FieldAPIKey, cfg.APIKeyEnc)
		if err != nil {
			return nil, fmt.Errorf("decrypt api_key for gateway %s: %w", cfg.ID, err)
		}
	}
	if cfg.WebhookSecretEnc != "" {
		webhookSecret, _, err = s.cipher.DecryptField(cfg.TenantID, cfg.ID, cfg.Provider, cfg.Environment, gc.FieldWebhookSecret, cfg.WebhookSecretEnc)
		if err != nil {
			return nil, fmt.Errorf("decrypt webhook_secret for gateway %s: %w", cfg.ID, err)
		}
	}
	if cfg.WebhookKeyEnc != "" {
		webhookKey, _, _ = s.cipher.DecryptField(cfg.TenantID, cfg.ID, cfg.Provider, cfg.Environment, gc.FieldWebhookKey, cfg.WebhookKeyEnc)
	}
	var sandboxTokenKey []byte
	if rawKey := strings.TrimSpace(os.Getenv("PAYMENT_GATEWAY_SANDBOX_TOKEN_KEY")); rawKey != "" {
		sandboxTokenKey = []byte(rawKey)
	}
	gwCfg := providers.GatewayConfig{
		Provider:            cfg.Provider,
		Environment:         string(cfg.Environment),
		APIKey:              apiKey,
		WebhookSecret:       webhookSecret,
		AllowedIPs:          append([]string(nil), cfg.AllowedIPs...),
		BaseURL:             cfg.BaseURLOverride,
		WebhookHeader:       cfg.WebhookHeader,
		WebhookSigEncoding:  cfg.WebhookSigEncoding,
		WebhookSigAlgo:      cfg.WebhookSigAlgo,
		EnabledMethods:      append([]string(nil), cfg.EnabledMethods...),
		SuccessURL:          cfg.SuccessURL,
		CancelURL:           cfg.CancelURL,
		AbacatePayPublicKey: strings.TrimSpace(os.Getenv("ABACATEPAY_WEBHOOK_PUBLIC_KEY")),
		SandboxFrontendURL:  strings.TrimRight(os.Getenv("PUBLIC_FRONTEND_URL"), "/"),
		SandboxTokenKey:     sandboxTokenKey,
	}
	gw, err := providers.DefaultRegistry().Build(gwCfg)
	if err != nil {
		return nil, err
	}
	return &providers.ResolvedGateway{
		ConfigID:                cfg.ID,
		TenantID:                cfg.TenantID,
		Provider:                cfg.Provider,
		Environment:             string(cfg.Environment),
		Status:                  string(cfg.Status),
		Revision:                cfg.Revision,
		WebhookSecret:           webhookSecret,
		WebhookHeader:           cfg.WebhookHeader,
		WebhookSigEncoding:      cfg.WebhookSigEncoding,
		WebhookSigAlgo:          cfg.WebhookSigAlgo,
		AllowedIPs:              append([]string(nil), cfg.AllowedIPs...),
		EnabledMethods:          append([]string(nil), cfg.EnabledMethods...),
		GatewayFeeBearer:        string(cfg.GatewayFeeBearer),
		SettlementReleasePolicy: string(cfg.SettlementReleasePolicy),
		AutoCancelOnManualPay:   cfg.AutoCancelOnManualPay,
		AutoCancelOnEdit:        cfg.AutoCancelOnEdit,
		SuccessURL:              cfg.SuccessURL,
		CancelURL:               cfg.CancelURL,
		WebhookKey:              webhookKey,
		Gateway:                 gw,
	}, nil
}
