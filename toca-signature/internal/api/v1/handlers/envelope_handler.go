package handlers

import (
	"errors"
	"time"

	"github.com/gin-gonic/gin"
	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-signature/internal/domain/envelope"
	"github.com/oginoino/toca/toca-signature/internal/service"
)

// EnvelopeHandler exposes endpoints over the local SignatureEnvelope state.
// Reads come from the repository directly; writes (cancel, resend) go through
// EnvelopeService so the Clicksign side and local state stay in sync.
type EnvelopeHandler struct {
	repo envelope.Repository
	svc  *service.EnvelopeService
}

type CreateEnvelopeForContractRequest struct {
	SignerAuth map[string][]string `json:"signer_auth,omitempty"`
	Locale     string              `json:"locale,omitempty"`
	Deadline   string              `json:"deadline,omitempty"`
}

func NewEnvelopeHandler(repo envelope.Repository, svc *service.EnvelopeService) *EnvelopeHandler {
	return &EnvelopeHandler{repo: repo, svc: svc}
}

// List godoc
// @Summary  List signature envelopes
// @Tags     signature
// @Security BearerAuth
// @Produce  json
// @Success  200 {object} response.Response
// @Router   /signature/envelopes [get]
func (h *EnvelopeHandler) List(c *gin.Context) {
	tenantID, err := pkgctx.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	envs, err := h.repo.ListByTenant(c.Request.Context(), tenantID, nil)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	response.Success(c, "Envelopes retrieved successfully", envs)
}

// GetByID godoc
// @Summary  Get a signature envelope by id
// @Tags     signature
// @Security BearerAuth
// @Produce  json
// @Param    id path string true "Envelope ID"
// @Success  200 {object} response.Response
// @Failure  404 {object} response.Response
// @Router   /signature/envelopes/{id} [get]
func (h *EnvelopeHandler) GetByID(c *gin.Context) {
	tenantID, err := pkgctx.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	env, err := h.repo.GetByID(c.Request.Context(), tenantID, c.Param("id"))
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	if env == nil {
		response.NotFound(c, "envelope not found")
		return
	}
	response.Success(c, "Envelope retrieved successfully", env)
}

// GetByContract godoc
// @Summary  Get the active envelope for a contract
// @Tags     signature
// @Security BearerAuth
// @Produce  json
// @Param    contractId path string true "Contract ID"
// @Success  200 {object} response.Response
// @Failure  404 {object} response.Response
// @Router   /signature/envelopes/by-contract/{contractId} [get]
func (h *EnvelopeHandler) GetByContract(c *gin.Context) {
	tenantID, err := pkgctx.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	env, err := h.repo.GetByContractID(c.Request.Context(), tenantID, c.Param("contractId"))
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	if env == nil {
		response.NotFound(c, "envelope not found for contract")
		return
	}
	response.Success(c, "Envelope retrieved successfully", env)
}

// Cancel godoc
// @Summary  Cancel an active signature envelope
// @Tags     signature
// @Security BearerAuth
// @Produce  json
// @Param    id path string true "Envelope ID"
// @Success  200 {object} response.Response
// @Failure  404 {object} response.Response
// @Router   /signature/envelopes/{id}/cancel [post]
func (h *EnvelopeHandler) Cancel(c *gin.Context) {
	tenantID, err := pkgctx.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	env, err := h.svc.Cancel(c.Request.Context(), tenantID, c.Param("id"))
	if err != nil {
		if errors.Is(err, service.ErrEnvelopeNotFound) {
			response.NotFound(c, err.Error())
			return
		}
		response.InternalServerError(c, err.Error())
		return
	}
	response.Success(c, "Envelope canceled", env)
}

// Reconcile godoc
// @Summary  Reconcile local envelope state with Clicksign
// @Description Force-refresh local state from Clicksign. Useful when webhooks
// @Description were missed (e.g. payload shape regressions, queue outages).
// @Description Republishes the matching domain events so toca-deal catches up.
// @Tags     signature
// @Security BearerAuth
// @Produce  json
// @Param    id path string true "Envelope ID"
// @Success  200 {object} response.Response
// @Failure  404 {object} response.Response
// @Router   /signature/envelopes/{id}/reconcile [post]
func (h *EnvelopeHandler) Reconcile(c *gin.Context) {
	tenantID, err := pkgctx.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	env, err := h.svc.Reconcile(c.Request.Context(), tenantID, c.Param("id"))
	if err != nil {
		if errors.Is(err, service.ErrEnvelopeNotFound) {
			response.NotFound(c, err.Error())
			return
		}
		response.InternalServerError(c, err.Error())
		return
	}
	response.Success(c, "Envelope reconciled", env)
}

// Resend godoc
// @Summary  Resend signing notification to all or a single signer
// @Tags     signature
// @Security BearerAuth
// @Produce  json
// @Param    id        path  string true  "Envelope ID"
// @Param    signer_id query string false "Internal signer id; empty resends to every pending signer"
// @Success  200 {object} response.Response
// @Failure  400 {object} response.Response
// @Failure  404 {object} response.Response
// @Router   /signature/envelopes/{id}/resend [post]
func (h *EnvelopeHandler) Resend(c *gin.Context) {
	tenantID, err := pkgctx.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	signerID := c.Query("signer_id")
	if signerID == "" {
		// Allow body { "signer_id": "..." } as an alternative — convenient
		// for clients that prefer JSON over query strings.
		var body struct {
			SignerID string `json:"signer_id"`
		}
		_ = c.ShouldBindJSON(&body)
		signerID = body.SignerID
	}
	env, err := h.svc.ResendNotification(c.Request.Context(), tenantID, c.Param("id"), signerID)
	if err != nil {
		switch {
		case errors.Is(err, service.ErrEnvelopeNotFound):
			response.NotFound(c, err.Error())
		case errors.Is(err, service.ErrSignerNotFound):
			response.NotFound(c, err.Error())
		default:
			// State-conflict: envelope already finished/canceled, signer
			// already signed, etc. Surface as 409.
			response.Conflict(c, err.Error())
		}
		return
	}
	response.Success(c, "Notification resent", env)
}

// ListEvents godoc
// @Summary  List webhook events received for an envelope (audit trail)
// @Tags     signature
// @Security BearerAuth
// @Produce  json
// @Param    id path string true "Envelope ID"
// @Success  200 {object} response.Response
// @Failure  404 {object} response.Response
// @Router   /signature/envelopes/{id}/events [get]
func (h *EnvelopeHandler) ListEvents(c *gin.Context) {
	tenantID, err := pkgctx.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	env, err := h.repo.GetByID(c.Request.Context(), tenantID, c.Param("id"))
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	if env == nil {
		response.NotFound(c, "envelope not found")
		return
	}
	if env.ExternalEnvelopeID == "" {
		response.Success(c, "Envelope has no Clicksign events yet", []envelope.WebhookEventRow{})
		return
	}
	events, err := h.repo.ListWebhookEvents(c.Request.Context(), env.ExternalEnvelopeID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	response.Success(c, "Events retrieved successfully", events)
}

// GetByContractInternal is the X-Internal-Key variant used by toca-deal
// (SignatureClient.GetByContract).
func (h *EnvelopeHandler) GetByContractInternal(c *gin.Context) {
	tenantID := c.Query("tenant_id")
	if tenantID == "" {
		response.ValidationError(c, "tenant_id query param required")
		return
	}
	env, err := h.repo.GetByContractID(c.Request.Context(), tenantID, c.Param("contractId"))
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	if env == nil {
		response.NotFound(c, "envelope not found for contract")
		return
	}
	response.Success(c, "Envelope retrieved successfully", env)
}

// CreateForContractInternal is the synchronous X-Internal-Key path used by
// toca-deal immediately after a user sends a contract for Clicksign. The
// EnvelopeService is idempotent, so this returns an existing active envelope
// when RabbitMQ already created one.
func (h *EnvelopeHandler) CreateForContractInternal(c *gin.Context) {
	tenantID := c.Query("tenant_id")
	if tenantID == "" {
		response.ValidationError(c, "tenant_id query param required")
		return
	}

	var req CreateEnvelopeForContractRequest
	_ = c.ShouldBindJSON(&req)

	opts := service.CreateOptions{
		Locale:     req.Locale,
		SignerAuth: make(map[string][]envelope.AuthMethod, len(req.SignerAuth)),
	}
	for signerID, methods := range req.SignerAuth {
		for _, method := range methods {
			if method != "" {
				opts.SignerAuth[signerID] = append(opts.SignerAuth[signerID], envelope.AuthMethod(method))
			}
		}
	}
	if len(opts.SignerAuth) == 0 {
		opts.SignerAuth = nil
	}
	if req.Deadline != "" {
		deadline, err := time.Parse(time.RFC3339, req.Deadline)
		if err != nil {
			response.ValidationError(c, "deadline must be RFC3339")
			return
		}
		opts.Deadline = &deadline
	}

	env, err := h.svc.CreateForContract(c.Request.Context(), tenantID, c.Param("contractId"), opts)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	response.Created(c, "Envelope created successfully", env)
}
