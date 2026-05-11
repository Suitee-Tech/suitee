package handlers

import (
	"github.com/gin-gonic/gin"
	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-signature/internal/domain/envelope"
)

// EnvelopeHandler exposes read-only endpoints over the local SignatureEnvelope
// state. The actual creation pipeline lives in EnvelopeService and is driven by
// the SignatureRequestedEvent subscriber (or POST /resend in PR 2).
type EnvelopeHandler struct {
	repo envelope.Repository
}

func NewEnvelopeHandler(repo envelope.Repository) *EnvelopeHandler {
	return &EnvelopeHandler{repo: repo}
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
