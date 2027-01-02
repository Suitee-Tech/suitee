package handlers

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/netip"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/response"
	chargedomain "github.com/oginoino/toca/toca-financial/internal/domain/charge"
	gc "github.com/oginoino/toca/toca-financial/internal/domain/gatewayconfig"
	"github.com/oginoino/toca/toca-financial/internal/providers"
	repository "github.com/oginoino/toca/toca-financial/internal/repositories"
	service "github.com/oginoino/toca/toca-financial/internal/services"
)

// WebhookEventStore persists sanitized webhook deliveries and enforces atomic
// idempotency across multiple toca-financial replicas.
type WebhookEventStore interface {
	Claim(ctx context.Context, evt *repository.PaymentWebhookEvent) (claimedID string, isDuplicate bool, err error)
	RecordEvent(ctx context.Context, evt *repository.PaymentWebhookEvent) error
	UpdateStatus(ctx context.Context, tenantID, id, status string, httpStatus int, errorCode, errorMsg string, processedAt *time.Time) error
	TouchGatewayWebhookStatus(ctx context.Context, tenantID, gatewayConfigID, status string, at time.Time) error
}

// PaymentWebhookHandler receives payment gateway webhooks via:
//   - POST /webhooks/payment/:webhook_key (multi-tenant, SHA-256 lookup)
//   - POST /webhooks/payment (legacy host fallback when Gateway != nil)
type PaymentWebhookHandler struct {
	Gateway       providers.PaymentGateway
	ChargeService *service.ChargeService
	AllowedIPs    []string
	Resolver      *providers.GatewayResolver
	EventStore    WebhookEventStore
	EventBus      events.EventBus
	DB            *database.PostgresDB
}

// NewPaymentWebhookHandler creates the handler. gateway may be nil — in that
// case the legacy /webhooks/payment endpoint returns 503.
func NewPaymentWebhookHandler(gw providers.PaymentGateway, svc *service.ChargeService, allowedIPs []string) *PaymentWebhookHandler {
	return &PaymentWebhookHandler{
		Gateway:       gw,
		ChargeService: svc,
		AllowedIPs:    allowedIPs,
	}
}

// WithMultiTenant wires the per-tenant resolver, persistent webhook store,
// event bus, and DB (for RLS-safe service lookups on public webhooks).
func (h *PaymentWebhookHandler) WithMultiTenant(
	resolver *providers.GatewayResolver,
	store WebhookEventStore,
	bus events.EventBus,
	db *database.PostgresDB,
) *PaymentWebhookHandler {
	h.Resolver = resolver
	h.EventStore = store
	h.EventBus = bus
	h.DB = db
	return h
}

// Handle serves both POST /webhooks/payment/:webhook_key and legacy POST /webhooks/payment.
func (h *PaymentWebhookHandler) Handle(c *gin.Context) {
	ctx := c.Request.Context()
	log := logger.FromContext(ctx).With("handler", "PaymentWebhookHandler")
	sourceIP := c.ClientIP()

	var (
		gw         = h.Gateway
		allowedIPs = h.AllowedIPs
		resolved   *providers.ResolvedGateway
		multi      bool
	)

	// Multi-tenant opaque webhook key resolution (never log or persist raw key).
	if rawKey := strings.TrimSpace(c.Param("webhook_key")); rawKey != "" {
		multi = true
		if h.Resolver == nil {
			response.Error(c, http.StatusServiceUnavailable, "payment gateway resolver not configured")
			return
		}
		var err error
		resolved, err = h.Resolver.ResolveByWebhookKeyHash(ctx, gc.HashWebhookKey(rawKey))
		if err != nil || resolved == nil || resolved.Gateway == nil {
			// Uniform 404 prevents tenant/config enumeration.
			response.Error(c, http.StatusNotFound, "webhook endpoint not found")
			return
		}
		gw = resolved.Gateway
		allowedIPs = resolved.AllowedIPs
	}

	providerName := "unknown"
	env := "production"
	tenantIDHint := ""
	gwConfigID := ""
	if gw != nil {
		providerName = gw.ProviderName()
	}
	if resolved != nil {
		providerName = resolved.Provider
		env = resolved.Environment
		tenantIDHint = resolved.TenantID
		gwConfigID = resolved.ConfigID
	}

	auditEntry := WebhookAuditEntry{
		ID:         newAuditID(),
		TenantID:   tenantIDHint,
		ReceivedAt: time.Now().UTC(),
		SourceIP:   sourceIP,
		Provider:   providerName,
	}
	defer func() {
		if auditEntry.Status != "" {
			AppendAudit(auditEntry)
		}
	}()

	if gw == nil {
		auditEntry.Status = "error"
		auditEntry.HTTPStatus = http.StatusServiceUnavailable
		auditEntry.ErrorMsg = "gateway not configured"
		response.Error(c, http.StatusServiceUnavailable, "payment gateway not configured")
		return
	}

	// 1. Allowlist de IP (com .Unmap() para IPv4-mapped IPv6)
	if len(allowedIPs) > 0 && !allowedIP(sourceIP, allowedIPs) {
		log.Warn("webhook blocked: IP not in allowlist", "ip", sourceIP, "provider", providerName)
		auditEntry.Status = "ip_blocked"
		auditEntry.HTTPStatus = http.StatusForbidden
		if h.EventStore != nil && tenantIDHint != "" {
			now := time.Now().UTC()
			_ = h.EventStore.RecordEvent(ctx, &repository.PaymentWebhookEvent{
				TenantID:        tenantIDHint,
				GatewayConfigID: gwConfigID,
				Provider:        providerName,
				Environment:     env,
				EventType:       "unknown",
				Status:          "ip_blocked",
				HTTPStatus:      http.StatusForbidden,
				SourceIP:        sourceIP,
				IsSimulated:     env == "sandbox",
				ProcessedAt:     &now,
			})
			_ = h.EventStore.TouchGatewayWebhookStatus(ctx, tenantIDHint, gwConfigID, "ip_blocked", now)
		}
		response.Error(c, http.StatusForbidden, "IP not allowed")
		return
	}

	// 2. Leitura do body (limitado a 2 MB)
	body, err := io.ReadAll(io.LimitReader(c.Request.Body, 2<<20))
	if err != nil {
		auditEntry.Status = "error"
		auditEntry.HTTPStatus = http.StatusBadRequest
		response.Error(c, http.StatusBadRequest, "failed to read request body")
		return
	}
	sanitized := service.SanitizeWebhookPayload(providerName, body)
	auditEntry.RawPayload = string(sanitized)

	// 3. Verificação de assinatura (com query params quando o adaptador suportar, ex.: Mercado Pago)
	var verifyErr error
	if rv, ok := gw.(providers.WebhookRequestVerifier); ok {
		verifyErr = rv.VerifyWebhookRequest(c.Request.Header, c.Request.URL.Query(), body)
	} else {
		verifyErr = gw.VerifyWebhookSignature(c.Request.Header, body)
	}
	if verifyErr != nil {
		if errors.Is(verifyErr, providers.ErrGatewaySignatureInvalid) {
			log.Warn("webhook signature invalid", "provider", providerName)
			auditEntry.Status = "signature_invalid"
			auditEntry.HTTPStatus = http.StatusForbidden
			if h.EventStore != nil && tenantIDHint != "" {
				now := time.Now().UTC()
				_ = h.EventStore.RecordEvent(ctx, &repository.PaymentWebhookEvent{
					TenantID:         tenantIDHint,
					GatewayConfigID:  gwConfigID,
					Provider:         providerName,
					Environment:      env,
					EventType:        "unknown",
					Status:           "signature_invalid",
					HTTPStatus:       http.StatusForbidden,
					SourceIP:         sourceIP,
					IsSimulated:      env == "sandbox",
					PayloadSanitized: sanitized,
					ProcessedAt:      &now,
				})
				_ = h.EventStore.TouchGatewayWebhookStatus(ctx, tenantIDHint, gwConfigID, "signature_invalid", now)
			}
			response.Error(c, http.StatusForbidden, "invalid webhook signature")
			return
		}
		auditEntry.Status = "error"
		auditEntry.HTTPStatus = http.StatusBadRequest
		auditEntry.ErrorMsg = service.SanitizeWebhookError(verifyErr.Error())
		response.Error(c, http.StatusBadRequest, "invalid webhook request")
		return
	}

	// 4. Parse do evento (+ enricher autenticado p/ provedores ID-only como Mercado Pago)
	evt, err := gw.ParseWebhookEvent(body)
	if err == nil {
		if enricher, ok := gw.(providers.WebhookEnricher); ok {
			enriched, enrichErr := enricher.EnrichWebhookEvent(ctx, evt)
			if enrichErr != nil {
				if errors.Is(enrichErr, providers.ErrGatewayChargeNotFound) || errors.Is(enrichErr, providers.ErrGatewayEventNotRecognized) {
					err = enrichErr
				} else {
					auditEntry.Status = "error"
					auditEntry.HTTPStatus = http.StatusBadGateway
					auditEntry.ErrorMsg = service.SanitizeWebhookError(enrichErr.Error())
					response.Error(c, http.StatusBadGateway, "failed to verify payment status with provider")
					return
				}
			} else if enriched != nil {
				evt = enriched
			}
		}
	}
	if err != nil {
		if errors.Is(err, providers.ErrGatewayEventNotRecognized) {
			log.Info("webhook event ignored (type not recognized)", "provider", providerName)
			auditEntry.Status = "ignored"
			auditEntry.EventType = "unknown"
			auditEntry.HTTPStatus = http.StatusAccepted
			if h.EventStore != nil && tenantIDHint != "" {
				now := time.Now().UTC()
				_ = h.EventStore.RecordEvent(ctx, &repository.PaymentWebhookEvent{
					TenantID:         tenantIDHint,
					GatewayConfigID:  gwConfigID,
					Provider:         providerName,
					Environment:      env,
					EventType:        "unknown",
					Status:           "ignored",
					HTTPStatus:       http.StatusAccepted,
					SourceIP:         sourceIP,
					IsSimulated:      env == "sandbox",
					PayloadSanitized: sanitized,
					ProcessedAt:      &now,
				})
			}
			c.JSON(http.StatusAccepted, gin.H{"status": "ignored", "reason": "event type not actionable"})
			return
		}
		if errors.Is(err, providers.ErrGatewayChargeNotFound) {
			auditEntry.Status = "error"
			auditEntry.HTTPStatus = http.StatusBadRequest
			auditEntry.ErrorMsg = "charge_id missing"
			response.Error(c, http.StatusBadRequest, "charge_id missing in webhook payload")
			return
		}
		auditEntry.Status = "error"
		auditEntry.HTTPStatus = http.StatusBadRequest
		auditEntry.ErrorMsg = service.SanitizeWebhookError(err.Error())
		response.Error(c, http.StatusBadRequest, "invalid webhook payload")
		return
	}

	auditEntry.EventType = string(evt.EventType)
	auditEntry.ChargeID = evt.ChargeID
	auditEntry.ExternalID = evt.ExternalID
	auditEntry.AmountCents = evt.AmountCents

	log.Info("webhook event received",
		"provider", evt.Provider,
		"event_type", string(evt.EventType),
		"charge_id", evt.ChargeID,
		"external_id", evt.ExternalID,
		"amount_cents", evt.AmountCents,
		"environment", env,
	)

	// 5. Resolve charge owner + enforce tenant/environment isolation before mutation
	chargeTenantID, err := h.ChargeService.GetTenantByChargeID(ctx, evt.ChargeID)
	if err != nil {
		if errors.Is(err, chargedomain.ErrNotFound) || errors.Is(err, chargedomain.ErrChargeNotFound) {
			auditEntry.Status = "error"
			auditEntry.HTTPStatus = http.StatusNotFound
			response.Error(c, http.StatusNotFound, "charge not found")
			return
		}
		auditEntry.Status = "error"
		auditEntry.HTTPStatus = http.StatusInternalServerError
		auditEntry.ErrorMsg = service.SanitizeWebhookError(err.Error())
		response.Error(c, http.StatusInternalServerError, "internal error processing webhook")
		return
	}

	if multi && chargeTenantID != resolved.TenantID {
		log.Warn("webhook tenant mismatch blocked", "charge_id", evt.ChargeID)
		auditEntry.Status = "tenant_mismatch"
		auditEntry.HTTPStatus = http.StatusNotFound
		if h.EventStore != nil {
			now := time.Now().UTC()
			_ = h.EventStore.RecordEvent(ctx, &repository.PaymentWebhookEvent{
				TenantID:         resolved.TenantID,
				GatewayConfigID:  gwConfigID,
				Provider:         providerName,
				Environment:      env,
				ExternalID:       evt.ExternalID,
				EventType:        string(evt.EventType),
				Status:           "tenant_mismatch",
				HTTPStatus:       http.StatusNotFound,
				SourceIP:         sourceIP,
				ErrorCode:        "tenant_mismatch",
				IsSimulated:      env == "sandbox",
				PayloadSanitized: sanitized,
				ProcessedAt:      &now,
			})
			_ = h.EventStore.TouchGatewayWebhookStatus(ctx, resolved.TenantID, gwConfigID, "tenant_mismatch", now)
		}
		// Uniform 404 so cross-tenant charge_id probing learns nothing.
		response.Error(c, http.StatusNotFound, "charge not found")
		return
	}

	tenantID := chargeTenantID
	auditEntry.TenantID = tenantID
	tenantCtx := pkgcontext.WithTenantID(ctx, tenantID)

	if multi {
		ch, lookupErr := h.getChargeForWebhook(tenantCtx, tenantID, evt.ChargeID)
		if lookupErr != nil {
			if errors.Is(lookupErr, chargedomain.ErrNotFound) || errors.Is(lookupErr, chargedomain.ErrChargeNotFound) {
				response.Error(c, http.StatusNotFound, "charge not found")
				return
			}
			response.Error(c, http.StatusInternalServerError, "internal error processing webhook")
			return
		}
		expectedSandbox := env == "sandbox"
		if ch.GatewayConfigID != "" && gwConfigID != "" && ch.GatewayConfigID != gwConfigID {
			auditEntry.Status = "environment_mismatch"
			auditEntry.HTTPStatus = http.StatusNotFound
			if h.EventStore != nil {
				now := time.Now().UTC()
				_ = h.EventStore.RecordEvent(ctx, &repository.PaymentWebhookEvent{
					TenantID:         tenantID,
					GatewayConfigID:  gwConfigID,
					Provider:         providerName,
					Environment:      env,
					ExternalID:       evt.ExternalID,
					ChargeID:         evt.ChargeID,
					EventType:        string(evt.EventType),
					Status:           "environment_mismatch",
					HTTPStatus:       http.StatusNotFound,
					SourceIP:         sourceIP,
					ErrorCode:        "gateway_mismatch",
					IsSimulated:      expectedSandbox,
					PayloadSanitized: sanitized,
					ProcessedAt:      &now,
				})
				_ = h.EventStore.TouchGatewayWebhookStatus(ctx, tenantID, gwConfigID, "environment_mismatch", now)
			}
			response.Error(c, http.StatusNotFound, "charge not found")
			return
		}
		if ch.IsSandbox != expectedSandbox {
			auditEntry.Status = "environment_mismatch"
			auditEntry.HTTPStatus = http.StatusUnprocessableEntity
			if h.EventStore != nil {
				now := time.Now().UTC()
				amt := evt.AmountCents
				_ = h.EventStore.RecordEvent(ctx, &repository.PaymentWebhookEvent{
					TenantID:         tenantID,
					GatewayConfigID:  gwConfigID,
					Provider:         providerName,
					Environment:      env,
					ExternalID:       evt.ExternalID,
					ChargeID:         evt.ChargeID,
					EventType:        string(evt.EventType),
					AmountCents:      &amt,
					Status:           "environment_mismatch",
					HTTPStatus:       http.StatusUnprocessableEntity,
					SourceIP:         sourceIP,
					ErrorCode:        "environment_mismatch",
					IsSimulated:      expectedSandbox,
					PayloadSanitized: sanitized,
					ProcessedAt:      &now,
				})
				_ = h.EventStore.TouchGatewayWebhookStatus(ctx, tenantID, gwConfigID, "environment_mismatch", now)
			}
			response.Error(c, http.StatusUnprocessableEntity, "environment mismatch between webhook and charge")
			return
		}
		if multi && evt.IsSimulated && !expectedSandbox {
			auditEntry.Status = "environment_mismatch"
			auditEntry.HTTPStatus = http.StatusUnprocessableEntity
			if h.EventStore != nil {
				now := time.Now().UTC()
				amt := evt.AmountCents
				_ = h.EventStore.RecordEvent(ctx, &repository.PaymentWebhookEvent{
					TenantID:         tenantID,
					GatewayConfigID:  gwConfigID,
					Provider:         providerName,
					Environment:      env,
					ExternalID:       evt.ExternalID,
					ChargeID:         evt.ChargeID,
					EventType:        string(evt.EventType),
					AmountCents:      &amt,
					Status:           "environment_mismatch",
					HTTPStatus:       http.StatusUnprocessableEntity,
					SourceIP:         sourceIP,
					ErrorCode:        "simulated_event_in_production",
					IsSimulated:      true,
					PayloadSanitized: sanitized,
					ProcessedAt:      &now,
				})
				_ = h.EventStore.TouchGatewayWebhookStatus(ctx, tenantID, gwConfigID, "environment_mismatch", now)
			}
			response.ErrorWithCode(c, http.StatusUnprocessableEntity, "environment_mismatch", "simulated webhook events are rejected on production endpoints", nil)
			return
		}
	}

	// 6. Dispatch by event type
	switch evt.EventType {
	case providers.GatewayEventPaymentConfirmed:
		h.handlePaymentConfirmed(c, tenantCtx, tenantID, gwConfigID, providerName, env, sourceIP, sanitized, evt, &auditEntry)

	case providers.GatewayEventPaymentFailed:
		now := time.Now().UTC()
		isSim := env == "sandbox" || evt.IsSimulated
		var claimedID string
		if h.EventStore != nil {
			var (
				isDup    bool
				claimErr error
			)
			claimedID, isDup, claimErr = h.EventStore.Claim(ctx, &repository.PaymentWebhookEvent{
				TenantID:         tenantID,
				GatewayConfigID:  gwConfigID,
				Provider:         providerName,
				Environment:      env,
				ExternalEventID:  strings.TrimSpace(evt.ExternalEventID),
				ExternalID:       evt.ExternalID,
				ChargeID:         evt.ChargeID,
				EventType:        string(evt.EventType),
				SourceIP:         sourceIP,
				IsSimulated:      isSim,
				PayloadSanitized: sanitized,
			})
			if claimErr != nil {
				response.Error(c, http.StatusInternalServerError, "failed to persist webhook claim")
				return
			}
			if isDup {
				auditEntry.Status = "duplicate"
				auditEntry.HTTPStatus = http.StatusOK
				c.JSON(http.StatusOK, gin.H{"status": "duplicate", "event_type": string(evt.EventType)})
				return
			}
		}
		if h.EventBus != nil && !isSim {
			if pubErr := h.EventBus.PublishReliable(ctx, contracts.PaymentFailedEvent{
				Data: contracts.PaymentFailedEventPayload{
					ChargeID:        evt.ChargeID,
					TenantID:        tenantID,
					Provider:        providerName,
					Environment:     env,
					ExternalEventID: strings.TrimSpace(evt.ExternalEventID),
					ExternalID:      evt.ExternalID,
					FailureReason:   service.SanitizeWebhookError(evt.FailureReason),
					IsSimulated:     false,
					OccurredAt:      now.Format(time.RFC3339),
				},
			}); pubErr != nil {
				safeErr := service.SanitizeWebhookError(pubErr.Error())
				if h.EventStore != nil && claimedID != "" {
					_ = h.EventStore.UpdateStatus(ctx, tenantID, claimedID, "error", http.StatusInternalServerError, "publish_failed", safeErr, &now)
				}
				auditEntry.Status = "error"
				auditEntry.HTTPStatus = http.StatusInternalServerError
				response.Error(c, http.StatusInternalServerError, "failed to publish payment failure alert")
				return
			}
		}
		if h.EventStore != nil && claimedID != "" {
			_ = h.EventStore.UpdateStatus(ctx, tenantID, claimedID, "processed", http.StatusAccepted, "", "", &now)
			_ = h.EventStore.TouchGatewayWebhookStatus(ctx, tenantID, gwConfigID, "processed", now)
		}
		auditEntry.Status = "processed"
		auditEntry.HTTPStatus = http.StatusAccepted
		c.JSON(http.StatusAccepted, gin.H{"status": "acknowledged", "action": "alerted", "event_type": string(evt.EventType)})

	case providers.GatewayEventPaymentRefunded:
		now := time.Now().UTC()
		isSim := env == "sandbox" || evt.IsSimulated
		refundedCents := evt.RefundedCents
		if refundedCents <= 0 {
			refundedCents = evt.AmountCents
		}
		isPartial := evt.AmountCents > 0 && refundedCents > 0 && refundedCents < evt.AmountCents
		var claimedID string
		if h.EventStore != nil {
			amt := refundedCents
			var (
				isDup    bool
				claimErr error
			)
			claimedID, isDup, claimErr = h.EventStore.Claim(ctx, &repository.PaymentWebhookEvent{
				TenantID:         tenantID,
				GatewayConfigID:  gwConfigID,
				Provider:         providerName,
				Environment:      env,
				ExternalEventID:  strings.TrimSpace(evt.ExternalEventID),
				ExternalID:       evt.ExternalID,
				ChargeID:         evt.ChargeID,
				EventType:        string(evt.EventType),
				AmountCents:      &amt,
				SourceIP:         sourceIP,
				IsSimulated:      isSim,
				PayloadSanitized: sanitized,
			})
			if claimErr != nil {
				response.Error(c, http.StatusInternalServerError, "failed to persist webhook claim")
				return
			}
			if isDup {
				auditEntry.Status = "duplicate"
				auditEntry.HTTPStatus = http.StatusOK
				c.JSON(http.StatusOK, gin.H{"status": "duplicate", "event_type": string(evt.EventType)})
				return
			}
		}
		if h.EventBus != nil && !isSim {
			if pubErr := h.EventBus.PublishReliable(ctx, contracts.PaymentRefundedReviewRequiredEvent{
				Data: contracts.PaymentRefundedReviewRequiredEventPayload{
					ChargeID:        evt.ChargeID,
					TenantID:        tenantID,
					Provider:        providerName,
					Environment:     env,
					ExternalEventID: strings.TrimSpace(evt.ExternalEventID),
					ExternalID:      evt.ExternalID,
					RefundedCents:   refundedCents,
					IsPartial:       isPartial,
					IsSimulated:     false,
					OccurredAt:      now.Format(time.RFC3339),
				},
			}); pubErr != nil {
				safeErr := service.SanitizeWebhookError(pubErr.Error())
				if h.EventStore != nil && claimedID != "" {
					_ = h.EventStore.UpdateStatus(ctx, tenantID, claimedID, "error", http.StatusInternalServerError, "publish_failed", safeErr, &now)
				}
				auditEntry.Status = "error"
				auditEntry.HTTPStatus = http.StatusInternalServerError
				response.Error(c, http.StatusInternalServerError, "failed to publish payment refund alert")
				return
			}
		}
		if h.EventStore != nil && claimedID != "" {
			_ = h.EventStore.UpdateStatus(ctx, tenantID, claimedID, "processed", http.StatusAccepted, "", "", &now)
			_ = h.EventStore.TouchGatewayWebhookStatus(ctx, tenantID, gwConfigID, "processed", now)
		}
		auditEntry.Status = "processed"
		auditEntry.HTTPStatus = http.StatusAccepted
		c.JSON(http.StatusAccepted, gin.H{"status": "acknowledged", "action": "manual_review", "event_type": string(evt.EventType)})

	case providers.GatewayEventPaymentPending:
		c.JSON(http.StatusAccepted, gin.H{"status": "acknowledged", "action": "none", "event_type": string(evt.EventType)})

	default:
		c.JSON(http.StatusAccepted, gin.H{"status": "ignored", "reason": "event type not actionable"})
	}
}

func (h *PaymentWebhookHandler) handlePaymentConfirmed(
	c *gin.Context,
	tenantCtx context.Context,
	tenantID, gwConfigID, providerName, env, sourceIP string,
	sanitized []byte,
	evt *providers.GatewayWebhookEvent,
	auditEntry *WebhookAuditEntry,
) {
	ctx := c.Request.Context()
	log := logger.FromContext(ctx)

	var claimedID string
	if h.EventStore != nil {
		amt := evt.AmountCents
		var feePtr *int64
		if evt.GatewayFeeCents > 0 {
			f := evt.GatewayFeeCents
			feePtr = &f
		}
		methodUsed := strings.TrimSpace(evt.PaymentMethodUsed)
		if methodUsed == "" || methodUsed == "UNKNOWN" {
			methodUsed = strings.TrimSpace(evt.Provider)
		}
		cid, isDup, claimErr := h.EventStore.Claim(ctx, &repository.PaymentWebhookEvent{
			TenantID:          tenantID,
			GatewayConfigID:   gwConfigID,
			Provider:          providerName,
			Environment:       env,
			ExternalEventID:   strings.TrimSpace(evt.ExternalEventID),
			ExternalID:        evt.ExternalID,
			ChargeID:          evt.ChargeID,
			EventType:         string(evt.EventType),
			PaymentMethodUsed: methodUsed,
			AmountCents:       &amt,
			GatewayFeeCents:   feePtr,
			SourceIP:          sourceIP,
			IsSimulated:       env == "sandbox" || evt.IsSimulated,
			PayloadSanitized:  sanitized,
		})
		if claimErr != nil {
			log.Error("webhook: failed to claim event", "charge_id", evt.ChargeID, "error", claimErr)
			auditEntry.Status = "error"
			auditEntry.HTTPStatus = http.StatusInternalServerError
			auditEntry.ErrorMsg = service.SanitizeWebhookError(claimErr.Error())
			response.Error(c, http.StatusInternalServerError, "failed to persist webhook claim")
			return
		}
		if isDup {
			auditEntry.Status = "duplicate"
			auditEntry.HTTPStatus = http.StatusOK
			response.Success(c, "evento duplicado ignorado (idempotente)", gin.H{
				"charge_id": evt.ChargeID,
				"status":    "duplicate",
			})
			return
		}
		claimedID = cid
	}

	amountFloat := float64(evt.AmountCents) / 100.0
	paidAt := evt.PaidAt
	if paidAt.IsZero() {
		paidAt = time.Now().UTC()
	}

	paymentMethod := strings.TrimSpace(evt.PaymentMethodUsed)
	if paymentMethod == "" || paymentMethod == "UNKNOWN" {
		paymentMethod = evt.Provider
	}
	feeBearer := "agency"
	settlementPolicy := "on_received"
	if h.Resolver != nil && gwConfigID != "" {
		if resolved, rErr := h.Resolver.ResolveByID(ctx, tenantID, gwConfigID); rErr == nil && resolved != nil {
			if resolved.GatewayFeeBearer != "" {
				feeBearer = resolved.GatewayFeeBearer
			}
			if resolved.SettlementReleasePolicy != "" {
				settlementPolicy = resolved.SettlementReleasePolicy
			}
		}
	}
	settlement := &service.GatewaySettlement{
		FeeCents:           evt.GatewayFeeCents,
		AmountCents:        evt.AmountCents,
		SettlementPolicy:   settlementPolicy,
		FeeBearer:          feeBearer,
		Provider:           evt.Provider,
		ExternalID:         evt.ExternalID,
		ExternalEventID:    evt.ExternalEventID,
		ReceiptURL:         evt.ReceiptURL,
		PSPSessionID:       evt.PSPSessionID,
		PSPPaymentIntentID: evt.PSPPaymentIntentID,
		PSPOrderID:         evt.PSPOrderID,
		PSPChargeID:        evt.PSPChargeID,
	}

	var markErr error
	var ch *chargedomain.Charge
	runMark := func(workCtx context.Context) error {
		var err error
		ch, err = h.ChargeService.MarkPaidFromWebhook(
			workCtx,
			tenantID,
			evt.ChargeID,
			paymentMethod,
			amountFloat,
			evt.ExternalID,
			paidAt,
			settlement,
		)
		return err
	}
	if h.DB != nil {
		markErr = h.DB.RunInServiceContext(tenantCtx, runMark)
	} else {
		markErr = runMark(tenantCtx)
	}

	now := time.Now().UTC()
	if markErr != nil {
		if errors.Is(markErr, chargedomain.ErrChargeAlreadyPaid) {
			if h.EventStore != nil && claimedID != "" {
				_ = h.EventStore.UpdateStatus(ctx, tenantID, claimedID, "processed", http.StatusOK, "", "", &now)
				_ = h.EventStore.TouchGatewayWebhookStatus(ctx, tenantID, gwConfigID, "processed", now)
			}
			auditEntry.Status = "processed"
			auditEntry.HTTPStatus = http.StatusOK
			response.Success(c, "cobrança já estava paga (idempotente)", gin.H{
				"charge_id": evt.ChargeID,
				"status":    "already_paid",
			})
			return
		}
		lowerErr := strings.ToLower(markErr.Error())
		if strings.Contains(lowerErr, "charge is already paid") {
			// Deduplicate paired PSP events (Stripe cs_ + pi_, Pagar.me or_ + ch_)
			// against the charge's stored PSP correlation IDs before flagging double payment.
			if existing, gErr := h.getChargeForWebhook(tenantCtx, tenantID, evt.ChargeID); gErr == nil && existing != nil {
				samePSPPayment := (evt.PSPSessionID != "" && existing.PSPSessionID == evt.PSPSessionID) ||
					(evt.PSPPaymentIntentID != "" && existing.PSPPaymentIntentID == evt.PSPPaymentIntentID) ||
					(evt.PSPOrderID != "" && existing.PSPOrderID == evt.PSPOrderID) ||
					(evt.PSPChargeID != "" && existing.PSPChargeID == evt.PSPChargeID)
				if samePSPPayment {
					if h.EventStore != nil && claimedID != "" {
						_ = h.EventStore.UpdateStatus(ctx, tenantID, claimedID, "duplicate", http.StatusOK, "", "", &now)
						_ = h.EventStore.TouchGatewayWebhookStatus(ctx, tenantID, gwConfigID, "duplicate", now)
					}
					auditEntry.Status = "duplicate"
					auditEntry.HTTPStatus = http.StatusOK
					response.Success(c, "evento correlato duplicado ignorado (idempotente)", gin.H{
						"charge_id": evt.ChargeID,
						"status":    "duplicate",
					})
					return
				}
			}
			// Distinct external_id arrived for an already-PAID charge: flag for manual review
			// and return 202 (never 500, preventing endless PSP retry storms).
			safeErr := service.SanitizeWebhookError(markErr.Error())
			if h.EventStore != nil && claimedID != "" {
				_ = h.EventStore.UpdateStatus(ctx, tenantID, claimedID, "amount_mismatch", http.StatusAccepted, "double_payment_review", safeErr, &now)
				_ = h.EventStore.TouchGatewayWebhookStatus(ctx, tenantID, gwConfigID, "amount_mismatch", now)
			}
			auditEntry.Status = "amount_mismatch"
			auditEntry.HTTPStatus = http.StatusAccepted
			auditEntry.ErrorMsg = safeErr
			c.JSON(http.StatusAccepted, gin.H{
				"success":   true,
				"status":    "already_paid_review",
				"charge_id": evt.ChargeID,
				"message":   "cobrança já quitada por outro pagamento; evento encaminhado para revisão",
			})
			return
		}
		if strings.Contains(lowerErr, "cancelled charge") || strings.Contains(lowerErr, "reversed charge") || strings.Contains(lowerErr, "exceeds outstanding balance") {
			errCode := "cancelled_charge_paid_review"
			msg := "pagamento recebido para cobrança cancelada/estornada; encaminhado para revisão"
			if strings.Contains(lowerErr, "exceeds outstanding balance") {
				errCode = "overpayment_review"
				msg = "pagamento excede o saldo em aberto da cobrança; encaminhado para revisão"
			}
			safeErr := service.SanitizeWebhookError(markErr.Error())
			if h.EventStore != nil && claimedID != "" {
				_ = h.EventStore.UpdateStatus(ctx, tenantID, claimedID, "amount_mismatch", http.StatusAccepted, errCode, safeErr, &now)
				_ = h.EventStore.TouchGatewayWebhookStatus(ctx, tenantID, gwConfigID, "amount_mismatch", now)
			}
			auditEntry.Status = "amount_mismatch"
			auditEntry.HTTPStatus = http.StatusAccepted
			auditEntry.ErrorMsg = safeErr
			c.JSON(http.StatusAccepted, gin.H{
				"success":   true,
				"status":    errCode,
				"charge_id": evt.ChargeID,
				"message":   msg,
			})
			return
		}
		safeErr := service.SanitizeWebhookError(markErr.Error())
		if h.EventStore != nil && claimedID != "" {
			_ = h.EventStore.UpdateStatus(ctx, tenantID, claimedID, "error", http.StatusInternalServerError, "mark_paid_failed", safeErr, &now)
			_ = h.EventStore.TouchGatewayWebhookStatus(ctx, tenantID, gwConfigID, "error", now)
		}
		log.Error("webhook: failed to mark charge as paid", "charge_id", evt.ChargeID, "error", safeErr)
		auditEntry.Status = "error"
		auditEntry.HTTPStatus = http.StatusInternalServerError
		auditEntry.ErrorMsg = safeErr
		response.Error(c, http.StatusInternalServerError, "failed to process payment confirmation")
		return
	}

	if h.EventStore != nil && claimedID != "" {
		_ = h.EventStore.UpdateStatus(ctx, tenantID, claimedID, "processed", http.StatusOK, "", "", &now)
		_ = h.EventStore.TouchGatewayWebhookStatus(ctx, tenantID, gwConfigID, "processed", now)
	}
	auditEntry.Status = "processed"
	auditEntry.HTTPStatus = http.StatusOK
	respData := gin.H{
		"charge_id":   evt.ChargeID,
		"external_id": evt.ExternalID,
		"provider":    providerName,
	}
	if ch != nil && ch.IsSandbox {
		respData["is_sandbox"] = true
	}
	response.Success(c, "pagamento confirmado e cobrança baixada", respData)
}

func (h *PaymentWebhookHandler) getChargeForWebhook(tenantCtx context.Context, tenantID, chargeID string) (*chargedomain.Charge, error) {
	if h.DB == nil {
		return h.ChargeService.GetByID(tenantCtx, tenantID, chargeID)
	}
	var ch *chargedomain.Charge
	err := h.DB.RunInServiceContext(tenantCtx, func(txCtx context.Context) error {
		var gErr error
		ch, gErr = h.ChargeService.GetByID(txCtx, tenantID, chargeID)
		return gErr
	})
	return ch, err
}

// allowedIP verifies whether clientIP matches any exact IP or CIDR in allowed.
// IPv4-mapped IPv6 addresses (e.g. ::ffff:203.0.113.10) are unmapped before matching.
func allowedIP(clientIP string, allowed []string) bool {
	clientIP = strings.TrimSpace(clientIP)
	parsedClient, clientErr := netip.ParseAddr(clientIP)
	if clientErr == nil {
		parsedClient = parsedClient.Unmap()
	}
	for _, a := range allowed {
		a = strings.TrimSpace(a)
		if a == "" {
			continue
		}
		if strings.Contains(a, "/") {
			if clientErr != nil {
				continue
			}
			prefix, err := netip.ParsePrefix(a)
			if err != nil {
				continue
			}
			if prefix.Contains(parsedClient) {
				return true
			}
			continue
		}
		if parsedEntry, entryErr := netip.ParseAddr(a); entryErr == nil && clientErr == nil {
			if parsedEntry.Unmap() == parsedClient {
				return true
			}
			continue
		}
		if a == clientIP {
			return true
		}
	}
	return false
}
