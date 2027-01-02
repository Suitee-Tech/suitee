package handlers

import (
	"context"
	"crypto/sha256"
	"errors"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/response"
	chargedomain "github.com/oginoino/toca/toca-financial/internal/domain/charge"
	gc "github.com/oginoino/toca/toca-financial/internal/domain/gatewayconfig"
	"github.com/oginoino/toca/toca-financial/internal/providers"
	repository "github.com/oginoino/toca/toca-financial/internal/repositories"
	service "github.com/oginoino/toca/toca-financial/internal/services"
)

// SandboxCheckoutHandler serves the isolated simulated checkout page API:
//   - GET  /api/v1/public/sandbox-checkout/:chargeId
//   - POST /api/v1/public/sandbox-checkout/:chargeId/simulate
//
// Security (B08): token is read strictly from `Authorization: Sandbox <token>`
// (never query strings). Responses carry no-referrer, DENY framing, and no-store.
type SandboxCheckoutHandler struct {
	ChargeService *service.ChargeService
	GatewayRepo   *repository.PaymentGatewayRepository
	Cipher        *gc.Cipher
	Simulator     *PaymentGatewaySimulator
	DB            *database.PostgresDB
	TokenKey      []byte
	now           func() time.Time
}

func NewSandboxCheckoutHandler(
	chargeSvc *service.ChargeService,
	gwRepo *repository.PaymentGatewayRepository,
	cipher *gc.Cipher,
	sim *PaymentGatewaySimulator,
	db *database.PostgresDB,
) *SandboxCheckoutHandler {
	var key []byte
	if raw := strings.TrimSpace(os.Getenv("PAYMENT_GATEWAY_SANDBOX_TOKEN_KEY")); raw != "" {
		key = []byte(raw)
	}
	return &SandboxCheckoutHandler{
		ChargeService: chargeSvc,
		GatewayRepo:   gwRepo,
		Cipher:        cipher,
		Simulator:     sim,
		DB:            db,
		TokenKey:      key,
		now:           time.Now,
	}
}

func setSandboxSecurityHeaders(c *gin.Context) {
	c.Header("Referrer-Policy", "no-referrer")
	c.Header("X-Frame-Options", "DENY")
	c.Header("Content-Security-Policy", "frame-ancestors 'none'")
	c.Header("Cache-Control", "no-store")
}

func extractSandboxAuthToken(c *gin.Context) string {
	auth := strings.TrimSpace(c.GetHeader("Authorization"))
	if len(auth) > 8 && strings.EqualFold(auth[:8], "Sandbox ") {
		return strings.TrimSpace(auth[8:])
	}
	return ""
}

func (h *SandboxCheckoutHandler) resolveSigningKey(cfg *gc.Config, webhookSecret string) []byte {
	if len(h.TokenKey) > 0 {
		return h.TokenKey
	}
	if webhookSecret != "" {
		sum := sha256.Sum256([]byte("sandbox-token:" + webhookSecret))
		return sum[:]
	}
	return nil
}

func (h *SandboxCheckoutHandler) authorizeSandboxCharge(c *gin.Context) (*chargedomain.Charge, *gc.Config, string, string, bool) {
	ctx := c.Request.Context()
	chargeID := strings.TrimSpace(c.Param("chargeId"))
	token := extractSandboxAuthToken(c)
	if chargeID == "" || token == "" {
		response.Unauthorized(c, "missing sandbox authorization token")
		return nil, nil, "", "", false
	}

	tenantID, err := h.ChargeService.GetTenantByChargeID(ctx, chargeID)
	if err != nil {
		if errors.Is(err, chargedomain.ErrNotFound) || database.IsNoRows(err) {
			response.NotFound(c, "sandbox charge not found")
			return nil, nil, "", "", false
		}
		respondInternalError(c, err)
		return nil, nil, "", "", false
	}
	tenantCtx := pkgcontext.WithTenantID(ctx, tenantID)
	var ch *chargedomain.Charge
	if h.DB != nil {
		err = h.DB.RunInServiceContext(tenantCtx, func(txCtx context.Context) error {
			var gErr error
			ch, gErr = h.ChargeService.GetByID(txCtx, tenantID, chargeID)
			return gErr
		})
	} else {
		ch, err = h.ChargeService.GetByID(tenantCtx, tenantID, chargeID)
	}
	if err != nil {
		if errors.Is(err, chargedomain.ErrNotFound) || database.IsNoRows(err) {
			response.NotFound(c, "sandbox charge not found")
			return nil, nil, "", "", false
		}
		respondInternalError(c, err)
		return nil, nil, "", "", false
	}
	if ch == nil || !ch.IsSandbox {
		// Never expose or simulate real charges via sandbox checkout!
		response.NotFound(c, "sandbox charge not found")
		return nil, nil, "", "", false
	}
	if h.GatewayRepo == nil || h.Cipher == nil || ch.GatewayConfigID == "" {
		response.Error(c, http.StatusServiceUnavailable, "sandbox gateway not configured")
		return nil, nil, "", "", false
	}
	cfg, err := h.GatewayRepo.GetByID(ctx, tenantID, ch.GatewayConfigID)
	if err != nil {
		respondGatewayLookupError(c, err)
		return nil, nil, "", "", false
	}
	if cfg == nil || cfg.Environment != gc.EnvSandbox {
		response.NotFound(c, "sandbox gateway not found")
		return nil, nil, "", "", false
	}
	webhookSecret, _, err := h.Cipher.DecryptField(cfg.TenantID, cfg.ID, cfg.Provider, cfg.Environment, gc.FieldWebhookSecret, cfg.WebhookSecretEnc)
	if err != nil {
		response.Error(c, http.StatusInternalServerError, "failed to verify sandbox token")
		return nil, nil, "", "", false
	}
	claims, err := providers.VerifySandboxToken(h.resolveSigningKey(cfg, webhookSecret), token, h.now().UTC())
	if err != nil || claims.ChargeID != ch.ID || claims.TenantID != tenantID {
		response.Unauthorized(c, "invalid or expired sandbox token")
		return nil, nil, "", "", false
	}
	var plainWHKey string
	if cfg.WebhookKeyEnc != "" {
		plainWHKey, _, _ = h.Cipher.DecryptField(cfg.TenantID, cfg.ID, cfg.Provider, cfg.Environment, gc.FieldWebhookKey, cfg.WebhookKeyEnc)
	}
	return ch, cfg, plainWHKey, webhookSecret, true
}

func (h *SandboxCheckoutHandler) Get(c *gin.Context) {
	setSandboxSecurityHeaders(c)
	ch, cfg, _, _, ok := h.authorizeSandboxCharge(c)
	if !ok {
		return
	}
	response.Success(c, "Sandbox checkout loaded", gin.H{
		"charge_id":    ch.ID,
		"description":  ch.Description,
		"amount_cents": ch.TotalAmount.Cents(),
		"status":       string(ch.Status),
		"due_date":     ch.DueDate,
		"provider":     cfg.Provider,
		"is_sandbox":   true,
		"banner":       "AMBIENTE DE SIMULAÇÃO — SEM VALOR FINANCEIRO",
		"methods":      []string{"PIX", "BOLETO", "CARD"},
	})
}

func (h *SandboxCheckoutHandler) Simulate(c *gin.Context) {
	setSandboxSecurityHeaders(c)
	ch, cfg, plainWHKey, webhookSecret, ok := h.authorizeSandboxCharge(c)
	if !ok {
		return
	}
	var body struct {
		Action            string `json:"action"`
		PaymentMethodUsed string `json:"payment_method_used"`
		DelayMS           int    `json:"delay_ms"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		response.ValidationError(c, "invalid simulation payload")
		return
	}
	scenario := "payment.confirmed"
	switch strings.ToLower(strings.TrimSpace(body.Action)) {
	case "", "confirm", "payment.confirmed":
		scenario = "payment.confirmed"
	case "delay", "delayed_confirmation":
		scenario = "delayed_confirmation"
	case "fail", "payment.failed":
		scenario = "payment.failed"
	case "refund", "payment.refunded":
		scenario = "payment.refunded"
	default:
		response.ValidationError(c, "unsupported simulation action")
		return
	}
	if h.Simulator == nil {
		response.Error(c, http.StatusServiceUnavailable, "sandbox simulator not configured")
		return
	}
	res, err := h.Simulator.Run(c.Request.Context(), cfg, plainWHKey, webhookSecret, GatewaySimulateInput{
		GatewayConfigID:   cfg.ID,
		ChargeID:          ch.ID,
		Scenario:          scenario,
		PaymentMethodUsed: body.PaymentMethodUsed,
		AmountCents:       ch.TotalAmount.Cents(),
		DelayMS:           body.DelayMS,
	})
	if err != nil {
		response.Error(c, http.StatusBadRequest, err.Error())
		return
	}
	if res.StampColumn != "" && h.GatewayRepo != nil {
		_ = h.GatewayRepo.MarkValidationStamp(c.Request.Context(), cfg.TenantID, cfg.ID, res.StampColumn, h.now().UTC())
	}
	response.Success(c, "Sandbox simulation executed", res)
}
