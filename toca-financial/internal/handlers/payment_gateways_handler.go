package handlers

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/config"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/pkg/response"
	gc "github.com/oginoino/toca/toca-financial/internal/domain/gatewayconfig"
	"github.com/oginoino/toca/toca-financial/internal/providers"
	repository "github.com/oginoino/toca/toca-financial/internal/repositories"
	service "github.com/oginoino/toca/toca-financial/internal/services"
)

// StepUpVerifier abstracts toca-auth /api/v1/auth/internal/verify-step-up.
type StepUpVerifier interface {
	VerifyScopedStepUp(ctx context.Context, accountID, tenantID, action, resourceID, securityCode string) error
}

// PaymentGatewaysHandler implements multi-tenant payment gateway CRUD,
// credential rotation, testing, activation, cursor audit, and sandbox simulation.
type PaymentGatewaysHandler struct {
	Repo               *repository.PaymentGatewayRepository
	EventRepo          *repository.PaymentWebhookEventRepository
	PendingActions     *repository.PaymentGatewayPendingActionsRepository
	Cipher             *gc.Cipher
	Resolver           *providers.GatewayResolver
	ChargeService      *service.ChargeService
	Simulator          *PaymentGatewaySimulator
	StepUp             StepUpVerifier
	PermissionProvider auth.PermissionProvider
	EventBus           events.EventBus
	WebhookPublicBase  string
	IsRelease          bool
	SandboxAllowedEnv  bool
	now                func() time.Time
}

func NewPaymentGatewaysHandler(
	repo *repository.PaymentGatewayRepository,
	eventRepo *repository.PaymentWebhookEventRepository,
	cipher *gc.Cipher,
	resolver *providers.GatewayResolver,
	chargeSvc *service.ChargeService,
	sim *PaymentGatewaySimulator,
	stepUp StepUpVerifier,
	permProvider auth.PermissionProvider,
	bus events.EventBus,
	isRelease bool,
) *PaymentGatewaysHandler {
	sbxRaw := strings.TrimSpace(os.Getenv("PAYMENT_GATEWAY_ALLOW_SANDBOX_IN_PROD"))
	// Fail closed in release: sandbox in production requires explicit opt-in ("true").
	sbxEnv := strings.EqualFold(sbxRaw, "true")
	if !isRelease {
		sbxEnv = !strings.EqualFold(sbxRaw, "false")
	}
	return &PaymentGatewaysHandler{
		Repo:               repo,
		EventRepo:          eventRepo,
		Cipher:             cipher,
		Resolver:           resolver,
		ChargeService:      chargeSvc,
		Simulator:          sim,
		StepUp:             stepUp,
		PermissionProvider: permProvider,
		EventBus:           bus,
		WebhookPublicBase:  strings.TrimRight(strings.TrimSpace(os.Getenv("PUBLIC_GATEWAY_URL")), "/"),
		IsRelease:          isRelease,
		SandboxAllowedEnv:  sbxEnv,
		now:                time.Now,
	}
}

func respondGatewayLookupError(c *gin.Context, err error) {
	if errors.Is(err, gc.ErrNotFound) {
		response.NotFound(c, "payment gateway not found")
		return
	}
	respondInternalError(c, err)
}

func (h *PaymentGatewaysHandler) canManage(c *gin.Context, _ string) bool {
	if h.PermissionProvider == nil {
		return false
	}
	return auth.HasPermission(c, h.PermissionProvider, "finance:manage_gateway")
}

func (h *PaymentGatewaysHandler) requireProductionStepUp(c *gin.Context, tenantID, action, resourceID, securityCode string) bool {
	if h.StepUp == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"success": false, "code": "step_up_unavailable", "message": "step-up verification service unavailable"})
		return false
	}
	if strings.TrimSpace(securityCode) == "" {
		c.JSON(http.StatusPreconditionRequired, gin.H{"success": false, "code": "step_up_required", "message": "security_code required for production gateway mutations"})
		return false
	}
	accountID := c.GetString("user_id")
	if err := h.StepUp.VerifyScopedStepUp(c.Request.Context(), accountID, tenantID, action, resourceID, securityCode); err != nil {
		switch {
		case errors.Is(err, clients.ErrStepUpRequired):
			c.JSON(http.StatusPreconditionRequired, gin.H{"success": false, "code": "step_up_required", "message": err.Error()})
		case errors.Is(err, clients.ErrStepUpInvalid):
			c.JSON(http.StatusForbidden, gin.H{"success": false, "code": "step_up_invalid", "message": "invalid or expired security_code"})
		case errors.Is(err, clients.ErrStepUpRateLimited):
			c.JSON(http.StatusTooManyRequests, gin.H{"success": false, "code": "rate_limited", "message": "too many step-up attempts"})
		default:
			c.JSON(http.StatusServiceUnavailable, gin.H{"success": false, "code": "step_up_unavailable", "message": "step-up verification failed"})
		}
		return false
	}
	return true
}

func (h *PaymentGatewaysHandler) publishUpdated(ctx context.Context, cfg *gc.Config, changeType string) {
	if h.Resolver != nil {
		h.Resolver.Invalidate(cfg.TenantID, cfg.ID, cfg.Revision)
	}
	if h.EventBus == nil {
		return
	}
	_ = h.EventBus.PublishReliable(ctx, contracts.PaymentGatewayUpdatedEvent{
		Data: contracts.PaymentGatewayUpdatedEventPayload{
			TenantID:        cfg.TenantID,
			GatewayConfigID: cfg.ID,
			Provider:        cfg.Provider,
			Environment:     string(cfg.Environment),
			Revision:        cfg.Revision,
			ChangeType:      changeType,
			ChangedAt:       h.now().UTC().Format(time.RFC3339),
		},
	})
}

func (h *PaymentGatewaysHandler) decryptWHKey(cfg *gc.Config, reveal bool) string {
	if !reveal || h.Cipher == nil || cfg.WebhookKeyEnc == "" {
		return ""
	}
	plain, _, err := h.Cipher.DecryptField(cfg.TenantID, cfg.ID, cfg.Provider, cfg.Environment, gc.FieldWebhookKey, cfg.WebhookKeyEnc)
	if err != nil {
		return ""
	}
	return plain
}

// List returns masked gateway configs for the tenant plus the extensible catalog.
func (h *PaymentGatewaysHandler) List(c *gin.Context) {
	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	if h.Repo == nil {
		response.Error(c, http.StatusServiceUnavailable, "payment gateway repository not configured")
		return
	}
	cfgs, err := h.Repo.ListByTenant(c.Request.Context(), tenantID)
	if err != nil {
		respondInternalError(c, err)
		return
	}
	metrics, _ := h.Repo.GetHealthMetrics(c.Request.Context(), tenantID, h.now().UTC().Add(-24*time.Hour), h.now().UTC())
	reveal := h.canManage(c, tenantID)
	type maskedWithCounts struct {
		gc.MaskedConfig
		OpenChargesCount    int64 `json:"open_charges_count"`
		PendingActionsCount int64 `json:"pending_actions_count"`
	}
	masked := make([]maskedWithCounts, 0, len(cfgs))
	for _, cfg := range cfgs {
		mc := cfg.ToMasked(h.WebhookPublicBase, h.decryptWHKey(cfg, reveal), reveal)
		if !reveal {
			mc.AllowedIPs = []string{}
			mc.BaseURLOverride = ""
			mc.LastTestError = ""
		}
		m := metrics[cfg.ID]
		masked = append(masked, maskedWithCounts{
			MaskedConfig:        mc,
			OpenChargesCount:    m.OpenChargesCount,
			PendingActionsCount: m.PendingActionsCount + m.ProcessingCount + m.FailedPermanentCount,
		})
	}
	payload := gin.H{
		"configs": masked,
		"catalog": providers.DefaultRegistry().Catalog(),
	}
	if reveal {
		payload["trusted_proxies_configured"] = strings.TrimSpace(os.Getenv("TRUSTED_PROXIES")) != ""
		payload["sandbox_enabled_in_env"] = h.SandboxAllowedEnv
		payload["env_fallback_active"] = strings.EqualFold(strings.TrimSpace(os.Getenv("PAYMENT_GATEWAY_ALLOW_ENV_FALLBACK")), "true")
	}
	response.Success(c, "Payment gateways loaded", payload)
}

type upsertGatewayRequest struct {
	APIKey                  string    `json:"api_key"`
	WebhookSecret           string    `json:"webhook_secret"`
	WebhookHeader           *string   `json:"webhook_header"`
	WebhookSigEncoding      *string   `json:"webhook_sig_encoding"`
	WebhookSigAlgo          *string   `json:"webhook_sig_algo"`
	AllowedIPs              *[]string `json:"allowed_ips"`
	EnabledMethods          *[]string `json:"enabled_methods"`
	GatewayFeeBearer        *string   `json:"gateway_fee_bearer"`
	SettlementReleasePolicy *string   `json:"settlement_release_policy"`
	AutoCancelOnManualPay   *bool     `json:"auto_cancel_on_manual_pay"`
	AutoCancelOnEdit        *bool     `json:"auto_cancel_on_edit"`
	BaseURLOverride         *string   `json:"base_url_override"`
	SuccessURL              *string   `json:"success_url"`
	CancelURL               *string   `json:"cancel_url"`
	LGPDDPAAccepted         *bool     `json:"lgpd_dpa_accepted"`
	IntlTransferAck         *bool     `json:"intl_transfer_ack"`
	ToSVersion              *string   `json:"tos_version"`
	ExpectedRevision        *int      `json:"expected_revision"`
	SecurityCode            string    `json:"security_code"`
}

func validateAllowedIPs(ips []string) ([]string, error) {
	out := make([]string, 0, len(ips))
	for _, raw := range ips {
		item := strings.TrimSpace(raw)
		if item == "" {
			continue
		}
		if strings.Contains(item, "/") {
			p, err := netip.ParsePrefix(item)
			if err != nil {
				return nil, fmt.Errorf("invalid CIDR %q", item)
			}
			out = append(out, p.Masked().String())
			continue
		}
		addr, err := netip.ParseAddr(item)
		if err != nil {
			return nil, fmt.Errorf("invalid IP %q", item)
		}
		out = append(out, addr.Unmap().String())
	}
	return out, nil
}

func validateEnabledMethods(provider string, methods []string) ([]string, error) {
	caps, hasCaps := providers.DefaultRegistry().Capabilities(provider)
	seen := make(map[string]bool, len(methods))
	out := make([]string, 0, len(methods))
	for _, raw := range methods {
		m := strings.ToUpper(strings.TrimSpace(raw))
		if m == "" {
			continue
		}
		switch m {
		case "PIX", "BOLETO", "CARD":
		default:
			return nil, fmt.Errorf("unsupported payment method %q", raw)
		}
		if hasCaps && provider != "generic" && provider != "sandbox" {
			if (m == "PIX" && !caps.SupportsPix) ||
				(m == "BOLETO" && !caps.SupportsBoleto) ||
				(m == "CARD" && !caps.SupportsCard) {
				return nil, fmt.Errorf("provider %q does not support method %q", provider, m)
			}
		}
		if !seen[m] {
			seen[m] = true
			out = append(out, m)
		}
	}
	if len(out) == 0 {
		return nil, errors.New("at least one payment method must be enabled")
	}
	return out, nil
}

func validateOptionalRedirectURL(raw string, isRelease bool) error {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed.Host == "" {
		return fmt.Errorf("invalid redirect URL %q", trimmed)
	}
	if parsed.User != nil {
		return fmt.Errorf("redirect URL %q cannot include userinfo", trimmed)
	}
	scheme := strings.ToLower(parsed.Scheme)
	if isRelease && scheme != "https" {
		return fmt.Errorf("redirect URL %q must use https in production", trimmed)
	}
	if scheme != "https" && scheme != "http" {
		return fmt.Errorf("redirect URL %q must use http or https", trimmed)
	}
	return nil
}

func bindOptionalJSON(c *gin.Context, dst any) error {
	if c.Request == nil || c.Request.Body == nil || c.Request.ContentLength == 0 {
		return nil
	}
	err := c.ShouldBindJSON(dst)
	if errors.Is(err, io.EOF) {
		return nil
	}
	return err
}

func (h *PaymentGatewaysHandler) Upsert(c *gin.Context) {
	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	if h.Repo == nil || h.Cipher == nil {
		response.Error(c, http.StatusServiceUnavailable, "payment gateway cipher not configured")
		return
	}
	provider := strings.ToLower(strings.TrimSpace(c.Param("provider")))
	env := gc.Environment(strings.ToLower(strings.TrimSpace(c.Param("environment"))))
	if _, ok := providers.DefaultRegistry().Capabilities(provider); !ok {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"success": false, "code": "unknown_provider", "message": "unsupported payment provider"})
		return
	}
	if env != gc.EnvSandbox && env != gc.EnvProduction {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"success": false, "code": "invalid_environment", "message": "environment must be sandbox or production"})
		return
	}
	if provider == "sandbox" && env == gc.EnvProduction {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"success": false, "code": "sandbox_in_production_env", "message": "sandbox provider cannot be used in production environment"})
		return
	}

	var req upsertGatewayRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, "invalid gateway configuration payload")
		return
	}
	if err := providers.ValidateKeyPrefix(provider, string(env), req.APIKey); err != nil {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"success": false, "code": "gateway_key_env_mismatch", "message": err.Error()})
		return
	}
	if req.BaseURLOverride != nil && strings.TrimSpace(*req.BaseURLOverride) != "" {
		if _, err := providers.ValidateOutboundURL(strings.TrimSpace(*req.BaseURLOverride), h.IsRelease || env == gc.EnvProduction); err != nil {
			c.JSON(http.StatusUnprocessableEntity, gin.H{"success": false, "code": "gateway_ssrf_blocked", "message": err.Error()})
			return
		}
	}
	if req.SuccessURL != nil {
		if err := validateOptionalRedirectURL(*req.SuccessURL, h.IsRelease); err != nil {
			c.JSON(http.StatusUnprocessableEntity, gin.H{"success": false, "code": "invalid_redirect_url", "message": err.Error()})
			return
		}
	}
	if req.CancelURL != nil {
		if err := validateOptionalRedirectURL(*req.CancelURL, h.IsRelease); err != nil {
			c.JSON(http.StatusUnprocessableEntity, gin.H{"success": false, "code": "invalid_redirect_url", "message": err.Error()})
			return
		}
	}
	var validatedIPs []string
	if req.AllowedIPs != nil {
		validatedIPs, err = validateAllowedIPs(*req.AllowedIPs)
		if err != nil {
			c.JSON(http.StatusUnprocessableEntity, gin.H{"success": false, "code": "invalid_allowed_ip", "message": err.Error()})
			return
		}
	}
	var validatedMethods []string
	if req.EnabledMethods != nil {
		validatedMethods, err = validateEnabledMethods(provider, *req.EnabledMethods)
		if err != nil {
			c.JSON(http.StatusUnprocessableEntity, gin.H{"success": false, "code": "invalid_enabled_methods", "message": err.Error()})
			return
		}
	}
	if req.WebhookSigAlgo != nil {
		algo := strings.ToLower(strings.TrimSpace(*req.WebhookSigAlgo))
		if algo != "" && algo != "sha256" && algo != "sha1" {
			c.JSON(http.StatusUnprocessableEntity, gin.H{"success": false, "code": "invalid_sig_algo", "message": "webhook_sig_algo must be sha256 or sha1"})
			return
		}
		if algo == "sha1" && provider != "pagarme" {
			c.JSON(http.StatusUnprocessableEntity, gin.H{"success": false, "code": "invalid_sig_algo", "message": gc.ErrSHA1NotAllowedForAdapter.Error()})
			return
		}
	}
	if req.WebhookSigEncoding != nil {
		enc := strings.ToLower(strings.TrimSpace(*req.WebhookSigEncoding))
		if enc != "" && enc != "hex" && enc != "base64" {
			c.JSON(http.StatusUnprocessableEntity, gin.H{"success": false, "code": "invalid_sig_encoding", "message": "webhook_sig_encoding must be hex or base64"})
			return
		}
	}
	if req.GatewayFeeBearer != nil {
		fb := strings.ToLower(strings.TrimSpace(*req.GatewayFeeBearer))
		if fb != "" && fb != string(gc.FeeBearerAgency) && fb != string(gc.FeeBearerOwner) {
			c.JSON(http.StatusUnprocessableEntity, gin.H{"success": false, "code": "invalid_fee_bearer", "message": "gateway_fee_bearer must be agency or owner"})
			return
		}
	}
	if req.SettlementReleasePolicy != nil {
		sp := strings.ToLower(strings.TrimSpace(*req.SettlementReleasePolicy))
		if sp != "" && sp != string(gc.SettlementOnReceived) && sp != string(gc.SettlementOnConfirmed) {
			c.JSON(http.StatusUnprocessableEntity, gin.H{"success": false, "code": "invalid_settlement_policy", "message": "settlement_release_policy must be on_received or on_confirmed"})
			return
		}
	}

	// Locate existing config (if updating).
	existingList, err := h.Repo.ListByTenant(c.Request.Context(), tenantID)
	if err != nil {
		respondInternalError(c, err)
		return
	}
	var existing *gc.Config
	for _, item := range existingList {
		if item.Provider == provider && item.Environment == env {
			existing = item
			break
		}
	}

	stepUpVerified := false
	if env == gc.EnvProduction {
		resID := provider + ":" + string(env)
		if existing != nil {
			resID = existing.ID
		}
		if !h.requireProductionStepUp(c, tenantID, "payment_gateway.production.upsert", resID, req.SecurityCode) {
			return
		}
		stepUpVerified = true
	}

	actorID := c.GetString("user_id")
	if actorID == "" {
		actorID = "system"
	}
	now := h.now().UTC()
	var lgpdAt, intlAt *time.Time
	if req.LGPDDPAAccepted != nil && *req.LGPDDPAAccepted {
		lgpdAt = &now
	}
	if req.IntlTransferAck != nil && *req.IntlTransferAck {
		intlAt = &now
	}
	tosVersion := ""
	if req.ToSVersion != nil {
		tosVersion = strings.TrimSpace(*req.ToSVersion)
	}

	if existing == nil {
		sigAlgo := "sha256"
		if req.WebhookSigAlgo != nil && strings.TrimSpace(*req.WebhookSigAlgo) != "" {
			sigAlgo = strings.ToLower(strings.TrimSpace(*req.WebhookSigAlgo))
		}
		sigEnc := "hex"
		if req.WebhookSigEncoding != nil && strings.TrimSpace(*req.WebhookSigEncoding) != "" {
			sigEnc = strings.ToLower(strings.TrimSpace(*req.WebhookSigEncoding))
		}
		feeBearer := gc.FeeBearerAgency
		if req.GatewayFeeBearer != nil && strings.TrimSpace(*req.GatewayFeeBearer) != "" {
			feeBearer = gc.FeeBearer(strings.ToLower(strings.TrimSpace(*req.GatewayFeeBearer)))
		}
		settPolicy := gc.SettlementOnReceived
		if req.SettlementReleasePolicy != nil && strings.TrimSpace(*req.SettlementReleasePolicy) != "" {
			settPolicy = gc.SettlementReleasePolicy(strings.ToLower(strings.TrimSpace(*req.SettlementReleasePolicy)))
		}
		autoManual := true
		if req.AutoCancelOnManualPay != nil {
			autoManual = *req.AutoCancelOnManualPay
		}
		autoEdit := true
		if req.AutoCancelOnEdit != nil {
			autoEdit = *req.AutoCancelOnEdit
		}
		whHeader, baseOverride, successURL, cancelURL := "", "", "", ""
		if req.WebhookHeader != nil {
			whHeader = strings.TrimSpace(*req.WebhookHeader)
		}
		if req.BaseURLOverride != nil {
			baseOverride = strings.TrimSpace(*req.BaseURLOverride)
		}
		if req.SuccessURL != nil {
			successURL = strings.TrimSpace(*req.SuccessURL)
		}
		if req.CancelURL != nil {
			cancelURL = strings.TrimSpace(*req.CancelURL)
		}
		methods := validatedMethods
		if req.EnabledMethods == nil {
			methods = []string{"PIX"}
		}

		cfgID := uuid.NewString()
		whKey, err := gc.GenerateWebhookKey()
		if err != nil {
			respondInternalError(c, err)
			return
		}
		whKeyEnc, keyVer, err := h.Cipher.EncryptField(tenantID, cfgID, provider, env, gc.FieldWebhookKey, whKey)
		if err != nil {
			respondInternalError(c, err)
			return
		}
		var apiKeyEnc, apiLast4, whSecretEnc string
		if strings.TrimSpace(req.APIKey) != "" {
			apiKeyEnc, keyVer, err = h.Cipher.EncryptField(tenantID, cfgID, provider, env, gc.FieldAPIKey, strings.TrimSpace(req.APIKey))
			if err != nil {
				respondInternalError(c, err)
				return
			}
			apiLast4 = gc.Last4(req.APIKey)
		}
		secretPlain := strings.TrimSpace(req.WebhookSecret)
		if secretPlain == "" && provider == "sandbox" {
			var genErr error
			secretPlain, genErr = gc.GenerateWebhookKey()
			if genErr != nil {
				respondInternalError(c, genErr)
				return
			}
		}
		if secretPlain != "" {
			whSecretEnc, keyVer, err = h.Cipher.EncryptField(tenantID, cfgID, provider, env, gc.FieldWebhookSecret, secretPlain)
			if err != nil {
				respondInternalError(c, err)
				return
			}
		}
		cfg := &gc.Config{
			ID:                      cfgID,
			TenantID:                tenantID,
			Provider:                provider,
			Environment:             env,
			Status:                  gc.StatusDraft,
			IsDefault:               false,
			WebhookKeyHash:          gc.HashWebhookKey(whKey),
			WebhookKeyEnc:           whKeyEnc,
			WebhookKeyLast6:         gc.Last6(whKey),
			APIKeyEnc:               apiKeyEnc,
			APIKeyLast4:             apiLast4,
			WebhookSecretEnc:        whSecretEnc,
			WebhookHeader:           whHeader,
			WebhookSigEncoding:      sigEnc,
			WebhookSigAlgo:          sigAlgo,
			AllowedIPs:              validatedIPs,
			EnabledMethods:          methods,
			GatewayFeeBearer:        feeBearer,
			SettlementReleasePolicy: settPolicy,
			AutoCancelOnManualPay:   autoManual,
			AutoCancelOnEdit:        autoEdit,
			BaseURLOverride:         baseOverride,
			SuccessURL:              successURL,
			CancelURL:               cancelURL,
			KeyVersion:              keyVer,
			SandboxAllowed:          true,
			LGPDDPAAcceptedAt:       lgpdAt,
			IntlTransferAckAt:       intlAt,
			ToSVersion:              tosVersion,
			CreatedBy:               actorID,
			UpdatedBy:               actorID,
		}
		if err := h.Repo.Create(c.Request.Context(), cfg, gc.Rotation{
			TenantID:        tenantID,
			GatewayConfigID: cfgID,
			ChangeType:      "created",
			KeyVersion:      keyVer,
			APIKeyLast4:     apiLast4,
			ActorID:         actorID,
			StepUpVerified:  stepUpVerified,
		}); err != nil {
			if errors.Is(err, gc.ErrAlreadyExists) {
				response.ErrorWithCode(c, http.StatusConflict, "gateway_already_exists", err.Error(), nil)
				return
			}
			respondInternalError(c, err)
			return
		}
		h.publishUpdated(c.Request.Context(), cfg, "created")
		response.Created(c, "Payment gateway created", cfg.ToMasked(h.WebhookPublicBase, whKey, true))
		return
	}

	// Update existing config: preserve omitted fields and existing key_version unless re-encrypting secrets.
	if req.WebhookHeader != nil {
		existing.WebhookHeader = strings.TrimSpace(*req.WebhookHeader)
	}
	if req.WebhookSigEncoding != nil && strings.TrimSpace(*req.WebhookSigEncoding) != "" {
		existing.WebhookSigEncoding = strings.ToLower(strings.TrimSpace(*req.WebhookSigEncoding))
	}
	if req.WebhookSigAlgo != nil && strings.TrimSpace(*req.WebhookSigAlgo) != "" {
		existing.WebhookSigAlgo = strings.ToLower(strings.TrimSpace(*req.WebhookSigAlgo))
	}
	if req.AllowedIPs != nil {
		existing.AllowedIPs = validatedIPs
	}
	if req.EnabledMethods != nil {
		existing.EnabledMethods = validatedMethods
	}
	if req.GatewayFeeBearer != nil && strings.TrimSpace(*req.GatewayFeeBearer) != "" {
		existing.GatewayFeeBearer = gc.FeeBearer(strings.ToLower(strings.TrimSpace(*req.GatewayFeeBearer)))
	}
	if req.SettlementReleasePolicy != nil && strings.TrimSpace(*req.SettlementReleasePolicy) != "" {
		existing.SettlementReleasePolicy = gc.SettlementReleasePolicy(strings.ToLower(strings.TrimSpace(*req.SettlementReleasePolicy)))
	}
	if req.AutoCancelOnManualPay != nil {
		existing.AutoCancelOnManualPay = *req.AutoCancelOnManualPay
	}
	if req.AutoCancelOnEdit != nil {
		existing.AutoCancelOnEdit = *req.AutoCancelOnEdit
	}
	if req.BaseURLOverride != nil {
		existing.BaseURLOverride = strings.TrimSpace(*req.BaseURLOverride)
	}
	if req.SuccessURL != nil {
		existing.SuccessURL = strings.TrimSpace(*req.SuccessURL)
	}
	if req.CancelURL != nil {
		existing.CancelURL = strings.TrimSpace(*req.CancelURL)
	}
	if lgpdAt != nil && existing.LGPDDPAAcceptedAt == nil {
		existing.LGPDDPAAcceptedAt = lgpdAt
	}
	if intlAt != nil && existing.IntlTransferAckAt == nil {
		existing.IntlTransferAckAt = intlAt
	}
	if tosVersion != "" {
		existing.ToSVersion = tosVersion
	}
	existing.UpdatedBy = actorID
	if req.BaseURLOverride != nil && strings.TrimSpace(*req.BaseURLOverride) != strings.TrimSpace(existing.BaseURLOverride) {
		if strings.TrimSpace(*req.BaseURLOverride) != "" && strings.TrimSpace(req.APIKey) == "" && provider != "sandbox" && provider != "generic" {
			c.JSON(http.StatusUnprocessableEntity, gin.H{
				"success": false,
				"code":    "api_key_required_for_url_override",
				"message": "Reinforme a chave de API ao alterar o endereço base (base_url_override).",
			})
			return
		}
	}
	existing.APIKeyEnc = ""
	existing.APIKeyLast4 = ""
	existing.WebhookSecretEnc = ""
	keyVer := existing.KeyVersion
	if strings.TrimSpace(req.APIKey) != "" {
		enc, ver, encErr := h.Cipher.EncryptField(tenantID, existing.ID, provider, env, gc.FieldAPIKey, strings.TrimSpace(req.APIKey))
		if encErr != nil {
			respondInternalError(c, encErr)
			return
		}
		existing.APIKeyEnc = enc
		existing.APIKeyLast4 = gc.Last4(req.APIKey)
		keyVer = ver
	}
	if strings.TrimSpace(req.WebhookSecret) != "" {
		enc, ver, encErr := h.Cipher.EncryptField(tenantID, existing.ID, provider, env, gc.FieldWebhookSecret, strings.TrimSpace(req.WebhookSecret))
		if encErr != nil {
			respondInternalError(c, encErr)
			return
		}
		existing.WebhookSecretEnc = enc
		keyVer = ver
	}
	existing.KeyVersion = keyVer
	changeType := "policy_updated"
	if existing.APIKeyEnc != "" || existing.WebhookSecretEnc != "" {
		changeType = "credentials_updated"
	}
	expRev := 0
	if req.ExpectedRevision != nil && *req.ExpectedRevision > 0 {
		expRev = *req.ExpectedRevision
	}
	updated, err := h.Repo.UpdateConfig(c.Request.Context(), existing, gc.Rotation{
		TenantID:       tenantID,
		ChangeType:     changeType,
		ActorID:        actorID,
		StepUpVerified: stepUpVerified,
	}, expRev)
	if err != nil {
		if errors.Is(err, gc.ErrRevisionConflict) {
			response.ErrorWithCode(c, http.StatusConflict, "revision_conflict", err.Error(), nil)
			return
		}
		if errors.Is(err, gc.ErrNotFound) {
			response.NotFound(c, "payment gateway not found")
			return
		}
		respondInternalError(c, err)
		return
	}
	h.publishUpdated(c.Request.Context(), updated, changeType)
	response.Success(c, "Payment gateway updated", updated.ToMasked(h.WebhookPublicBase, h.decryptWHKey(updated, true), true))
}

func (h *PaymentGatewaysHandler) Test(c *gin.Context) {
	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	var req struct {
		GatewayConfigID string `json:"gateway_config_id"`
		Provider        string `json:"provider"`
		Environment     string `json:"environment"`
		APIKey          string `json:"api_key"`
		BaseURLOverride string `json:"base_url_override"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, "invalid test payload")
		return
	}
	var (
		gwCfg      providers.GatewayConfig
		saved      *gc.Config
		hasUnsaved bool
		ctx        = c.Request.Context()
		now        = h.now().UTC()
	)
	if strings.TrimSpace(req.GatewayConfigID) != "" {
		cfg, gErr := h.Repo.GetByID(ctx, tenantID, req.GatewayConfigID)
		if gErr != nil {
			respondGatewayLookupError(c, gErr)
			return
		}
		saved = cfg
		var apiKey string
		if trimmedKey := strings.TrimSpace(req.APIKey); trimmedKey != "" {
			apiKey = trimmedKey
			hasUnsaved = true
		} else if cfg.APIKeyEnc != "" && h.Cipher != nil {
			apiKey, _, err = h.Cipher.DecryptField(cfg.TenantID, cfg.ID, cfg.Provider, cfg.Environment, gc.FieldAPIKey, cfg.APIKeyEnc)
			if err != nil {
				respondInternalError(c, err)
				return
			}
		}
		baseURL := cfg.BaseURLOverride
		if trimmedURL := strings.TrimSpace(req.BaseURLOverride); trimmedURL != "" && trimmedURL != cfg.BaseURLOverride {
			// Security: never send a stored decrypted production/sandbox API key
			// to an unsaved caller-supplied base_url_override (key exfiltration).
			if strings.TrimSpace(req.APIKey) == "" {
				c.JSON(http.StatusUnprocessableEntity, gin.H{
					"success": false,
					"code":    "api_key_required_for_url_override",
					"message": "informe a api_key ao testar um endereço personalizado não salvo",
				})
				return
			}
			if _, vErr := providers.ValidateOutboundURL(trimmedURL, h.IsRelease || cfg.Environment == gc.EnvProduction); vErr != nil {
				c.JSON(http.StatusUnprocessableEntity, gin.H{"success": false, "code": "gateway_ssrf_blocked", "message": vErr.Error()})
				return
			}
			baseURL = trimmedURL
			hasUnsaved = true
		}
		gwCfg = providers.GatewayConfig{
			Provider:    cfg.Provider,
			Environment: string(cfg.Environment),
			APIKey:      apiKey,
			BaseURL:     baseURL,
		}
	} else {
		envStr := strings.ToLower(strings.TrimSpace(req.Environment))
		if envStr != "sandbox" && envStr != "production" {
			c.JSON(http.StatusUnprocessableEntity, gin.H{"success": false, "code": "invalid_environment", "message": "environment must be sandbox or production"})
			return
		}
		if req.BaseURLOverride != "" {
			if _, err := providers.ValidateOutboundURL(req.BaseURLOverride, h.IsRelease || envStr == "production"); err != nil {
				c.JSON(http.StatusUnprocessableEntity, gin.H{"success": false, "code": "gateway_ssrf_blocked", "message": err.Error()})
				return
			}
		}
		gwCfg = providers.GatewayConfig{
			Provider:    strings.ToLower(strings.TrimSpace(req.Provider)),
			Environment: envStr,
			APIKey:      strings.TrimSpace(req.APIKey),
			BaseURL:     strings.TrimSpace(req.BaseURLOverride),
		}
	}
	gw, err := providers.DefaultRegistry().Build(gwCfg)
	if err != nil {
		if saved != nil && !hasUnsaved {
			_ = h.Repo.RecordTestResult(ctx, tenantID, saved.ID, false, err.Error(), now)
		}
		response.Error(c, http.StatusUnprocessableEntity, err.Error())
		return
	}
	pinger, ok := gw.(providers.GatewayPinger)
	if !ok {
		response.Success(c, "Provider does not support live ping", gin.H{"ok": true, "latency_ms": 0, "supports_ping": false, "status": "not_applicable"})
		return
	}
	start := time.Now()
	pingCtx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	pingErr := pinger.Ping(pingCtx)
	latency := time.Since(start).Milliseconds()
	latInt := int(latency)
	if pingErr != nil {
		safeErr := service.SanitizeWebhookError(pingErr.Error())
		if saved != nil && !hasUnsaved {
			saveCtx, sCancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
			_ = h.Repo.RecordTestResultWithLatency(saveCtx, tenantID, saved.ID, false, safeErr, &latInt, now)
			sCancel()
		}
		response.Success(c, "Gateway ping failed", gin.H{"ok": false, "latency_ms": latency, "error": safeErr})
		return
	}
	if saved != nil && !hasUnsaved {
		saveCtx, sCancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
		_ = h.Repo.RecordTestResultWithLatency(saveCtx, tenantID, saved.ID, true, "", &latInt, now)
		sCancel()
	}
	response.Success(c, "Gateway ping succeeded", gin.H{"ok": true, "latency_ms": latency, "supports_ping": true})
}

func (h *PaymentGatewaysHandler) Activate(c *gin.Context) {
	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	id := c.Param("id")
	cfg, err := h.Repo.GetByID(c.Request.Context(), tenantID, id)
	if err != nil {
		respondGatewayLookupError(c, err)
		return
	}
	var req struct {
		ExpectedRevision int    `json:"expected_revision"`
		OverrideReason   string `json:"override_reason"`
		SecurityCode     string `json:"security_code"`
	}
	if err := bindOptionalJSON(c, &req); err != nil {
		response.ValidationError(c, "invalid activate payload")
		return
	}

	stepUpVerified := false
	if cfg.Environment == gc.EnvProduction {
		sec := firstNonEmptyStr(req.SecurityCode, c.GetHeader("X-Step-Up-Code"))
		if !h.requireProductionStepUp(c, tenantID, "payment_gateway.production.activate", cfg.ID, sec) {
			return
		}
		stepUpVerified = true
	}
	// Warn-only readiness override per Decision #6 (reason >= 15 chars if incomplete).
	readiness := cfg.EvaluateReadiness()
	overrideReason := strings.TrimSpace(req.OverrideReason)
	if cfg.Environment == gc.EnvProduction && !readiness.Ready {
		if len(overrideReason) < 15 {
			c.JSON(http.StatusUnprocessableEntity, gin.H{
				"success": false,
				"code":    "gateway_checklist_incomplete",
				"message": "checklist de produção incompleto; informe override_reason com ao menos 15 caracteres para prosseguir",
				"data":    gin.H{"missing": readiness.Missing},
			})
			return
		}
	}
	if cfg.Provider != "sandbox" && cfg.Provider != "generic" && (cfg.LastTestOK == nil || !*cfg.LastTestOK) && overrideReason == "" {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"success": false, "code": "gateway_not_tested", "message": gc.ErrNotTested.Error()})
		return
	}
	actorID := c.GetString("user_id")
	if actorID == "" {
		actorID = "system"
	}
	activated, err := h.Repo.ActivateDefault(c.Request.Context(), tenantID, cfg.ID, req.ExpectedRevision, actorID, stepUpVerified, overrideReason, h.now().UTC())
	if err != nil {
		if errors.Is(err, gc.ErrRevisionConflict) {
			response.ErrorWithCode(c, http.StatusConflict, "revision_conflict", err.Error(), nil)
			return
		}
		if errors.Is(err, gc.ErrNotFound) {
			response.NotFound(c, "payment gateway not found")
			return
		}
		respondInternalError(c, err)
		return
	}
	h.publishUpdated(c.Request.Context(), activated, "activated")
	response.Success(c, "Payment gateway activated", activated.ToMasked(h.WebhookPublicBase, h.decryptWHKey(activated, true), true))
}

func (h *PaymentGatewaysHandler) Disable(c *gin.Context) {
	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	id := c.Param("id")
	cfg, err := h.Repo.GetByID(c.Request.Context(), tenantID, id)
	if err != nil {
		respondGatewayLookupError(c, err)
		return
	}
	stepUpVerified := false
	if cfg.Environment == gc.EnvProduction {
		var req struct {
			SecurityCode string `json:"security_code"`
		}
		if err := bindOptionalJSON(c, &req); err != nil {
			response.ValidationError(c, "invalid disable payload")
			return
		}
		sec := firstNonEmptyStr(req.SecurityCode, c.GetHeader("X-Step-Up-Code"))
		if !h.requireProductionStepUp(c, tenantID, "payment_gateway.production.disable", cfg.ID, sec) {
			return
		}
		stepUpVerified = true
	}
	actorID := c.GetString("user_id")
	if actorID == "" {
		actorID = "system"
	}
	updated, err := h.Repo.DisableAtomic(c.Request.Context(), tenantID, id, actorID, stepUpVerified)
	if err != nil {
		if errors.Is(err, gc.ErrNotFound) {
			response.NotFound(c, "payment gateway not found")
			return
		}
		response.Conflict(c, err.Error())
		return
	}
	h.publishUpdated(c.Request.Context(), updated, string(updated.Status))
	response.Success(c, "Payment gateway updated", updated.ToMasked(h.WebhookPublicBase, h.decryptWHKey(updated, true), true))
}

func (h *PaymentGatewaysHandler) RotateWebhookKey(c *gin.Context) {
	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	id := c.Param("id")
	cfg, err := h.Repo.GetByID(c.Request.Context(), tenantID, id)
	if err != nil {
		respondGatewayLookupError(c, err)
		return
	}
	var req struct {
		ExpectedRevision int    `json:"expected_revision"`
		GraceHours       int    `json:"grace_hours"`
		Force            bool   `json:"force"`
		SecurityCode     string `json:"security_code"`
	}
	if err := bindOptionalJSON(c, &req); err != nil {
		response.ValidationError(c, "invalid rotate webhook key payload")
		return
	}
	if h.Cipher == nil {
		response.Error(c, http.StatusServiceUnavailable, "payment gateway cipher not configured")
		return
	}
	stepUpVerified := false
	if cfg.Environment == gc.EnvProduction {
		sec := firstNonEmptyStr(req.SecurityCode, c.GetHeader("X-Step-Up-Code"))
		if !h.requireProductionStepUp(c, tenantID, "payment_gateway.production.rotate_webhook_key", cfg.ID, sec) {
			return
		}
		stepUpVerified = true
	}
	newKey, err := gc.GenerateWebhookKey()
	if err != nil {
		respondInternalError(c, err)
		return
	}
	newEnc, _, err := h.Cipher.EncryptField(tenantID, cfg.ID, cfg.Provider, cfg.Environment, gc.FieldWebhookKey, newKey)
	if err != nil {
		respondInternalError(c, err)
		return
	}
	actorID := c.GetString("user_id")
	if actorID == "" {
		actorID = "system"
	}
	updated, err := h.Repo.RotateWebhookKey(c.Request.Context(), tenantID, cfg.ID, req.ExpectedRevision, gc.HashWebhookKey(newKey), newEnc, gc.Last6(newKey), req.GraceHours, req.Force, actorID, stepUpVerified, h.now().UTC())
	if err != nil {
		if errors.Is(err, gc.ErrInvalidGraceHours) {
			response.ErrorWithCode(c, http.StatusUnprocessableEntity, "invalid_grace_hours", err.Error(), nil)
			return
		}
		if errors.Is(err, gc.ErrRotationInProgress) {
			response.ErrorWithCode(c, http.StatusConflict, "rotation_in_progress", err.Error(), nil)
			return
		}
		if errors.Is(err, gc.ErrRevisionConflict) {
			response.ErrorWithCode(c, http.StatusConflict, "revision_conflict", err.Error(), nil)
			return
		}
		respondInternalError(c, err)
		return
	}
	h.publishUpdated(c.Request.Context(), updated, "webhook_key_rotated")
	response.Success(c, "Webhook key rotated", updated.ToMasked(h.WebhookPublicBase, newKey, true))
}

func (h *PaymentGatewaysHandler) Delete(c *gin.Context) {
	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	id := c.Param("id")
	cfg, err := h.Repo.GetByID(c.Request.Context(), tenantID, id)
	if err != nil {
		respondGatewayLookupError(c, err)
		return
	}
	stepUpVerified := false
	if cfg.Environment == gc.EnvProduction {
		var req struct {
			SecurityCode string `json:"security_code"`
		}
		if err := bindOptionalJSON(c, &req); err != nil {
			response.ValidationError(c, "invalid delete payload")
			return
		}
		sec := firstNonEmptyStr(req.SecurityCode, c.GetHeader("X-Step-Up-Code"))
		if !h.requireProductionStepUp(c, tenantID, "payment_gateway.production.delete", cfg.ID, sec) {
			return
		}
		stepUpVerified = true
	}
	actorID := c.GetString("user_id")
	if actorID == "" {
		actorID = "system"
	}
	if err := h.Repo.SoftDelete(c.Request.Context(), tenantID, id, actorID, stepUpVerified); err != nil {
		if errors.Is(err, gc.ErrInvalidStateTransition) {
			response.ErrorWithCode(c, http.StatusConflict, "invalid_state_transition", "only draft or disabled gateways can be deleted", nil)
			return
		}
		respondInternalError(c, err)
		return
	}
	cfg.Revision++
	h.publishUpdated(c.Request.Context(), cfg, "deleted")
	response.Success(c, "Payment gateway deleted", gin.H{"deleted": true})
}

func (h *PaymentGatewaysHandler) Audit(c *gin.Context) {
	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	if h.EventRepo == nil {
		response.Success(c, "Audit log loaded", gin.H{"events": []repository.PaymentWebhookEvent{}, "next_cursor": ""})
		return
	}
	limit, _ := strconv.Atoi(c.Query("limit"))
	items, nextCursor, err := h.EventRepo.ListByTenantCursor(c.Request.Context(), tenantID, repository.WebhookEventFilter{
		Status:          c.Query("status"),
		Environment:     c.Query("environment"),
		Provider:        c.Query("provider"),
		ChargeID:        c.Query("charge_id"),
		GatewayConfigID: c.Query("gateway_config_id"),
		Limit:           limit,
		Cursor:          c.Query("cursor"),
	})
	if err != nil {
		if errors.Is(err, repository.ErrInvalidChargeIDFilter) || strings.Contains(err.Error(), "invalid gateway_config_id filter") {
			response.ValidationError(c, err.Error())
			return
		}
		respondInternalError(c, err)
		return
	}
	response.Success(c, "Audit log loaded", gin.H{"events": items, "next_cursor": nextCursor})
}

func (h *PaymentGatewaysHandler) CreateSandboxCharge(c *gin.Context) {
	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	if !h.SandboxAllowedEnv && config.IsReleaseEnv(os.Getenv("APP_ENV"), os.Getenv("APP_MODE")) {
		c.JSON(http.StatusForbidden, gin.H{"success": false, "code": "sandbox_disabled_in_prod", "message": "sandbox simulator disabled by environment policy"})
		return
	}
	cfg, err := h.Repo.GetByID(c.Request.Context(), tenantID, c.Param("id"))
	if err != nil {
		respondGatewayLookupError(c, err)
		return
	}
	if cfg == nil || cfg.Environment != gc.EnvSandbox || !cfg.SandboxAllowed {
		c.JSON(http.StatusForbidden, gin.H{"success": false, "code": "sandbox_disabled_in_prod", "message": "sandbox charge requires an allowed sandbox gateway"})
		return
	}
	var req struct {
		AmountCents int64  `json:"amount_cents"`
		Description string `json:"description"`
	}
	if err := bindOptionalJSON(c, &req); err != nil {
		response.ValidationError(c, "invalid sandbox charge payload")
		return
	}
	if req.AmountCents == 0 {
		req.AmountCents = 1000
	}
	if req.AmountCents < 100 || req.AmountCents > 5000000 {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"success": false, "code": "invalid_amount", "message": "amount_cents must be between 100 and 5000000"})
		return
	}
	if h.ChargeService == nil {
		response.Error(c, http.StatusServiceUnavailable, "charge service not configured")
		return
	}
	ch, err := h.ChargeService.CreateSandboxCharge(c.Request.Context(), tenantID, cfg.ID, req.AmountCents, req.Description)
	if err != nil {
		response.ValidationError(c, err.Error())
		return
	}
	link, err := h.ChargeService.GeneratePaymentLink(c.Request.Context(), tenantID, ch.ID)
	if err != nil {
		respondInternalError(c, err)
		return
	}
	var safeLink *PaymentLinkResponse
	if link != nil {
		var exp *time.Time
		if !link.ExpiresAt.IsZero() {
			t := link.ExpiresAt
			exp = &t
		}
		safeLink = &PaymentLinkResponse{
			URL:        link.URL,
			ExternalID: link.ExternalID,
			Provider:   link.Provider,
			ExpiresAt:  exp,
		}
	}
	response.Created(c, "Sandbox charge created", gin.H{
		"charge_id":    ch.ID,
		"description":  ch.Description,
		"amount_cents": ch.TotalAmount.Cents(),
		"is_sandbox":   true,
		"payment_link": safeLink,
	})
}

func (h *PaymentGatewaysHandler) Simulate(c *gin.Context) {
	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	if !h.SandboxAllowedEnv && config.IsReleaseEnv(os.Getenv("APP_ENV"), os.Getenv("APP_MODE")) {
		c.JSON(http.StatusForbidden, gin.H{"success": false, "code": "sandbox_disabled_in_prod", "message": "sandbox simulator disabled by environment policy"})
		return
	}
	var req GatewaySimulateInput
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, "invalid simulate payload")
		return
	}
	cfg, err := h.Repo.GetByID(c.Request.Context(), tenantID, req.GatewayConfigID)
	if err != nil {
		respondGatewayLookupError(c, err)
		return
	}
	if cfg == nil || cfg.Environment != gc.EnvSandbox || !cfg.SandboxAllowed {
		c.JSON(http.StatusForbidden, gin.H{"success": false, "code": "sandbox_disabled_in_prod", "message": "simulation requires an allowed sandbox gateway"})
		return
	}
	if h.Cipher == nil || h.Simulator == nil {
		response.Error(c, http.StatusServiceUnavailable, "sandbox simulator not configured")
		return
	}
	plainWHKey, _, err := h.Cipher.DecryptField(cfg.TenantID, cfg.ID, cfg.Provider, cfg.Environment, gc.FieldWebhookKey, cfg.WebhookKeyEnc)
	if err != nil {
		respondInternalError(c, err)
		return
	}
	var webhookSecret string
	if cfg.WebhookSecretEnc != "" {
		webhookSecret, _, err = h.Cipher.DecryptField(cfg.TenantID, cfg.ID, cfg.Provider, cfg.Environment, gc.FieldWebhookSecret, cfg.WebhookSecretEnc)
		if err != nil {
			respondInternalError(c, err)
			return
		}
	}
	// Validate caller-supplied charge_id belongs strictly to this tenant's sandbox
	// gateway config before dispatching through WebhookHandler (prevents cross-tenant oracle).
	if strings.TrimSpace(req.ChargeID) != "" && h.ChargeService != nil {
		existingCh, gErr := h.ChargeService.GetByID(c.Request.Context(), tenantID, strings.TrimSpace(req.ChargeID))
		if gErr != nil || existingCh == nil || !existingCh.IsSandbox || (existingCh.GatewayConfigID != "" && existingCh.GatewayConfigID != cfg.ID) {
			response.NotFound(c, "sandbox charge not found for this gateway")
			return
		}
	}
	// When running confirmation/duplicate scenarios against a blank or already-paid
	// charge, automatically spin up a fresh disposable SBX charge so the operator
	// can click Scenario 1 → Scenario 2 sequentially without manual resets.
	scLower := strings.ToLower(strings.TrimSpace(req.Scenario))
	if scLower == "payment.confirmed_duplicate" || scLower == "payment.confirmed" || scLower == "delayed_confirmation" {
		needFresh := strings.TrimSpace(req.ChargeID) == ""
		if !needFresh && h.ChargeService != nil {
			if curCh, gErr := h.ChargeService.GetByID(c.Request.Context(), tenantID, req.ChargeID); gErr == nil && curCh != nil && curCh.IsSandbox && string(curCh.Status) == "PAID" {
				needFresh = true
			}
		}
		if needFresh && h.ChargeService != nil {
			amt := req.AmountCents
			if amt <= 0 {
				amt = 1000
			}
			if fresh, cErr := h.ChargeService.CreateSandboxCharge(c.Request.Context(), tenantID, cfg.ID, amt, "SBX-Simulação "+scLower); cErr == nil && fresh != nil {
				req.ChargeID = fresh.ID
				req.AmountCents = fresh.TotalAmount.Cents()
			}
		}
	}
	res, err := h.Simulator.Run(c.Request.Context(), cfg, plainWHKey, webhookSecret, req)
	if err != nil {
		response.ValidationError(c, err.Error())
		return
	}
	now := h.now().UTC()
	_ = h.Repo.MarkValidationStamp(c.Request.Context(), tenantID, cfg.ID, "last_simulated_at", now)
	if res.StampColumn != "" {
		_ = h.Repo.MarkValidationStamp(c.Request.Context(), tenantID, cfg.ID, res.StampColumn, now)
	}
	response.Success(c, "Simulation executed", res)
}

// Health consolidates per-gateway circuit breaker state, 24h webhook metrics,
// open charges count, and pending cancel actions in ONE CTE query (ServicePool safe).
func (h *PaymentGatewaysHandler) Health(c *gin.Context) {
	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	if h.Repo == nil {
		response.Error(c, http.StatusServiceUnavailable, "payment gateway repository not configured")
		return
	}
	now := h.now().UTC()
	since := now.Add(-24 * time.Hour)
	cfgs, err := h.Repo.ListByTenant(c.Request.Context(), tenantID)
	if err != nil {
		respondInternalError(c, err)
		return
	}
	metrics, err := h.Repo.GetHealthMetrics(c.Request.Context(), tenantID, since, now)
	if err != nil {
		respondInternalError(c, err)
		return
	}
	reveal := h.canManage(c, tenantID)
	var recentByGW = make(map[string][]repository.PendingGatewayAction)
	if reveal && h.PendingActions != nil {
		if rows, rErr := h.PendingActions.ListRecentByTenant(c.Request.Context(), tenantID, 30); rErr == nil {
			for _, row := range rows {
				recentByGW[row.GatewayConfigID] = append(recentByGW[row.GatewayConfigID], row)
			}
		}
	}
	host, _ := os.Hostname()
	gateways := make([]gin.H, 0, len(cfgs))
	for _, cfg := range cfgs {
		m := metrics[cfg.ID]
		circuitState := "closed"
		var openUntil *time.Time
		if h.Resolver != nil && h.Resolver.Breaker() != nil {
			circuitState = h.Resolver.Breaker().State(cfg.ID).String()
			if until, ok := h.Resolver.Breaker().OpenUntil(cfg.ID); ok {
				u := until
				openUntil = &u
			}
		}
		var webhookAgeSec *int64
		if cfg.LastWebhookAt != nil {
			age := int64(now.Sub(cfg.LastWebhookAt.UTC()).Seconds())
			if age < 0 {
				age = 0
			}
			webhookAgeSec = &age
		}
		entry := gin.H{
			"gateway_config_id":    cfg.ID,
			"provider":             cfg.Provider,
			"environment":          cfg.Environment,
			"status":               cfg.Status,
			"is_default":           cfg.IsDefault,
			"circuit_state":        circuitState,
			"open_until":           openUntil,
			"last_test_ok":         cfg.LastTestOK,
			"last_test_at":         cfg.LastTestedAt,
			"last_test_latency_ms": m.LastTestLatencyMs,
			"last_webhook_at":      cfg.LastWebhookAt,
			"last_webhook_status":  cfg.LastWebhookStatus,
			"webhook_age_seconds":  webhookAgeSec,
			"open_charges_count":   m.OpenChargesCount,
			"rotation_expires_at":  cfg.PreviousWebhookKeyExpiresAt,
			"stats_24h": gin.H{
				"processed":         m.Processed24h,
				"duplicate":         m.Duplicate24h,
				"error":             m.Error24h,
				"signature_invalid": 0,
				"ip_blocked":        0,
				"amount_mismatch":   m.AmountMismatch24h,
			},
		}
		if reveal {
			entry["last_test_error"] = cfg.LastTestError
			entry["stats_24h"] = gin.H{
				"processed":         m.Processed24h,
				"duplicate":         m.Duplicate24h,
				"error":             m.Error24h,
				"signature_invalid": m.SignatureInvalid24h,
				"ip_blocked":        m.IPBlocked24h,
				"amount_mismatch":   m.AmountMismatch24h,
			}
			recent := recentByGW[cfg.ID]
			if recent == nil {
				recent = []repository.PendingGatewayAction{}
			}
			entry["pending_actions"] = gin.H{
				"pending":          m.PendingActionsCount,
				"processing":       m.ProcessingCount,
				"stuck_leases":     m.StuckLeasesCount,
				"failed_permanent": m.FailedPermanentCount,
				"recent":           recent,
			}
		}
		gateways = append(gateways, entry)
	}
	payload := gin.H{
		"instance_id":   host,
		"circuit_scope": "per_replica",
		"gateways":      gateways,
	}
	if reveal {
		payload["trusted_proxies_configured"] = strings.TrimSpace(os.Getenv("TRUSTED_PROXIES")) != ""
		payload["sandbox_enabled_in_env"] = h.SandboxAllowedEnv
		payload["env_fallback_active"] = strings.EqualFold(strings.TrimSpace(os.Getenv("PAYMENT_GATEWAY_ALLOW_ENV_FALLBACK")), "true")
	}
	response.Success(c, "Gateway health loaded", payload)
}

// HealthPing tests active/webhook_only gateways with bounded concurrency (max 2)
// and short per-gateway timeout (4s) to stay well inside securedFast's 15s deadline.
func (h *PaymentGatewaysHandler) HealthPing(c *gin.Context) {
	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	cfgs, err := h.Repo.ListByTenant(c.Request.Context(), tenantID)
	if err != nil {
		respondInternalError(c, err)
		return
	}
	targets := make([]*gc.Config, 0)
	for _, cfg := range cfgs {
		if cfg.Status == gc.StatusActive || cfg.Status == gc.StatusWebhookOnly {
			targets = append(targets, cfg)
		}
	}
	type pingItem struct {
		GatewayConfigID string `json:"gateway_config_id"`
		OK              bool   `json:"ok"`
		LatencyMs       int64  `json:"latency_ms"`
		Error           string `json:"error,omitempty"`
	}
	results := make([]pingItem, len(targets))
	sem := make(chan struct{}, 2)
	globalCtx, gCancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer gCancel()
	done := make(chan struct{}, len(targets))
	now := h.now().UTC()
	for i, cfg := range targets {
		go func(idx int, item *gc.Config) {
			defer func() { done <- struct{}{} }()
			sem <- struct{}{}
			defer func() { <-sem }()
			var apiKey string
			if item.APIKeyEnc != "" && h.Cipher != nil {
				var decErr error
				apiKey, _, decErr = h.Cipher.DecryptField(item.TenantID, item.ID, item.Provider, item.Environment, gc.FieldAPIKey, item.APIKeyEnc)
				if decErr != nil {
					results[idx] = pingItem{GatewayConfigID: item.ID, OK: false, Error: "credential decrypt failed"}
					return
				}
			}
			gw, bErr := providers.DefaultRegistry().Build(providers.GatewayConfig{
				Provider:    item.Provider,
				Environment: string(item.Environment),
				APIKey:      apiKey,
				BaseURL:     item.BaseURLOverride,
			})
			if bErr != nil {
				results[idx] = pingItem{GatewayConfigID: item.ID, OK: false, Error: service.SanitizeWebhookError(bErr.Error())}
				return
			}
			pinger, ok := gw.(providers.GatewayPinger)
			if !ok {
				results[idx] = pingItem{GatewayConfigID: item.ID, OK: true, LatencyMs: 0}
				return
			}
			start := time.Now()
			pCtx, pCancel := context.WithTimeout(globalCtx, 4*time.Second)
			pErr := pinger.Ping(pCtx)
			pCancel()
			lat := time.Since(start).Milliseconds()
			latInt := int(lat)
			if globalCtx.Err() != nil {
				results[idx] = pingItem{GatewayConfigID: item.ID, OK: false, LatencyMs: lat, Error: "global health ping timeout"}
				return
			}
			saveCtx, sCancel := context.WithTimeout(context.WithoutCancel(c.Request.Context()), 2*time.Second)
			if pErr != nil {
				safeErr := service.SanitizeWebhookError(pErr.Error())
				_ = h.Repo.RecordTestResultWithLatency(saveCtx, tenantID, item.ID, false, safeErr, &latInt, now)
				results[idx] = pingItem{GatewayConfigID: item.ID, OK: false, LatencyMs: lat, Error: safeErr}
			} else {
				_ = h.Repo.RecordTestResultWithLatency(saveCtx, tenantID, item.ID, true, "", &latInt, now)
				results[idx] = pingItem{GatewayConfigID: item.ID, OK: true, LatencyMs: lat}
			}
			sCancel()
		}(i, cfg)
	}
	for range targets {
		<-done
	}
	response.Success(c, "Gateway health check completed", gin.H{"results": results})
}

func (h *PaymentGatewaysHandler) RetryPendingAction(c *gin.Context) {
	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	if h.PendingActions == nil {
		response.Error(c, http.StatusServiceUnavailable, "pending actions repository not configured")
		return
	}
	id := c.Param("id")
	action, err := h.PendingActions.GetByID(c.Request.Context(), tenantID, id)
	if err != nil {
		if errors.Is(err, repository.ErrPendingActionNotFound) {
			response.NotFound(c, err.Error())
			return
		}
		respondInternalError(c, err)
		return
	}
	if h.Repo == nil {
		response.Error(c, http.StatusServiceUnavailable, "payment gateway repository not configured")
		return
	}
	var req struct {
		SecurityCode string `json:"security_code"`
	}
	if err := bindOptionalJSON(c, &req); err != nil {
		response.ValidationError(c, "invalid retry payload")
		return
	}
	cfg, gErr := h.Repo.GetByID(c.Request.Context(), tenantID, action.GatewayConfigID)
	if gErr != nil && !errors.Is(gErr, gc.ErrNotFound) {
		respondInternalError(c, gErr)
		return
	}
	// Fail closed: require step-up 2FA if gateway is production OR was soft-deleted.
	if cfg == nil || cfg.Environment == gc.EnvProduction {
		sec := firstNonEmptyStr(req.SecurityCode, c.GetHeader("X-Step-Up-Code"))
		if !h.requireProductionStepUp(c, tenantID, "payment_gateway.production.retry_action", action.ID, sec) {
			return
		}
	}
	actorID := c.GetString("user_id")
	if actorID == "" {
		actorID = "system"
	}
	if err := h.PendingActions.RetryFailedPermanent(c.Request.Context(), tenantID, id, actorID, h.now().UTC()); err != nil {
		switch {
		case errors.Is(err, repository.ErrPendingActionNotRetryable):
			response.ErrorWithCode(c, http.StatusConflict, "action_not_retryable", err.Error(), nil)
		case errors.Is(err, repository.ErrPendingActionAlreadyQueued):
			response.ErrorWithCode(c, http.StatusConflict, "action_already_queued", err.Error(), nil)
		default:
			respondInternalError(c, err)
		}
		return
	}
	response.Success(c, "Pending action re-queued", gin.H{"retried": true})
}

func (h *PaymentGatewaysHandler) ResolvePendingActionManual(c *gin.Context) {
	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	if h.PendingActions == nil {
		response.Error(c, http.StatusServiceUnavailable, "pending actions repository not configured")
		return
	}
	id := c.Param("id")
	action, err := h.PendingActions.GetByID(c.Request.Context(), tenantID, id)
	if err != nil {
		if errors.Is(err, repository.ErrPendingActionNotFound) {
			response.NotFound(c, err.Error())
			return
		}
		respondInternalError(c, err)
		return
	}
	if h.Repo == nil {
		response.Error(c, http.StatusServiceUnavailable, "payment gateway repository not configured")
		return
	}
	var req struct {
		Note         string `json:"note"`
		SecurityCode string `json:"security_code"`
	}
	if err := bindOptionalJSON(c, &req); err != nil {
		response.ValidationError(c, "invalid resolve payload")
		return
	}
	cfg, gErr := h.Repo.GetByID(c.Request.Context(), tenantID, action.GatewayConfigID)
	if gErr != nil && !errors.Is(gErr, gc.ErrNotFound) {
		respondInternalError(c, gErr)
		return
	}
	// Fail closed: require step-up 2FA if gateway is production OR was soft-deleted.
	if cfg == nil || cfg.Environment == gc.EnvProduction {
		sec := firstNonEmptyStr(req.SecurityCode, c.GetHeader("X-Step-Up-Code"))
		if !h.requireProductionStepUp(c, tenantID, "payment_gateway.production.resolve_action", action.ID, sec) {
			return
		}
	}
	actorID := c.GetString("user_id")
	if actorID == "" {
		actorID = "system"
	}
	if err := h.PendingActions.ResolveManual(c.Request.Context(), tenantID, id, actorID, req.Note, h.now().UTC()); err != nil {
		if errors.Is(err, repository.ErrPendingActionNotRetryable) {
			response.ErrorWithCode(c, http.StatusConflict, "action_not_retryable", err.Error(), nil)
			return
		}
		respondInternalError(c, err)
		return
	}
	response.Success(c, "Pending action marked resolved manually", gin.H{"resolved_manual": true})
}

func firstNonEmptyStr(vals ...string) string {
	for _, v := range vals {
		if t := strings.TrimSpace(v); t != "" {
			return t
		}
	}
	return ""
}
