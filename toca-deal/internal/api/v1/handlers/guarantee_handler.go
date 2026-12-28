package handlers

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/auth"
	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	"github.com/oginoino/toca/toca-deal/internal/domain/guarantee"
	service "github.com/oginoino/toca/toca-deal/internal/services"
)

type GuaranteeHandler struct {
	service            *service.GuaranteeService
	dealService        *service.DealService
	permissionProvider auth.PermissionProvider
}

func NewGuaranteeHandler(svc *service.GuaranteeService, dealSvc *service.DealService) *GuaranteeHandler {
	return &GuaranteeHandler{service: svc, dealService: dealSvc}
}

func (h *GuaranteeHandler) WithPermissionProvider(p auth.PermissionProvider) *GuaranteeHandler {
	h.permissionProvider = p
	return h
}

func respondGuaranteeError(c *gin.Context, err error) {
	switch {
	case errors.Is(err, guarantee.ErrNotFound):
		response.NotFound(c, err.Error())
	case errors.Is(err, guarantee.ErrConflict):
		response.Conflict(c, err.Error())
	case errors.Is(err, guarantee.ErrForbiddenStep):
		response.Forbidden(c, err.Error())
	case errors.Is(err, guarantee.ErrValidation),
		errors.Is(err, guarantee.ErrTransition),
		errors.Is(err, guarantee.ErrArt37),
		errors.Is(err, guarantee.ErrCapExceeded),
		errors.Is(err, guarantee.ErrNotAllowed):
		response.UnprocessableEntity(c, err.Error())
	default:
		response.InternalError(c, err)
	}
}

func (h *GuaranteeHandler) enforceDealScope(c *gin.Context, tenantID, dealID string) bool {
	if h.dealService == nil {
		return true
	}
	brokerScope := callerBrokerScope(c)
	if brokerScope == "" {
		return true
	}
	d, err := h.dealService.GetByID(c.Request.Context(), tenantID, dealID, brokerScope)
	if err != nil || d == nil {
		response.NotFound(c, "negócio não encontrado")
		return false
	}
	return true
}

func (h *GuaranteeHandler) canApproveGuarantee(c *gin.Context) bool {
	return h.permissionProvider != nil && (auth.HasPermission(c, h.permissionProvider, "deals:approve") ||
		auth.HasPermission(c, h.permissionProvider, "settings:manage_rent_analysis"))
}

func (h *GuaranteeHandler) GetForDeal(c *gin.Context) {
	tenantID, err := pkgctx.GetTenantID(c.Request.Context())
	if err != nil || tenantID == "" {
		response.Unauthorized(c, "tenant não identificado")
		return
	}
	dealID := c.Param("id")
	if !h.enforceDealScope(c, tenantID, dealID) {
		return
	}
	view, err := h.service.GetForDeal(c.Request.Context(), tenantID, dealID)
	if err != nil {
		respondGuaranteeError(c, err)
		return
	}
	response.Success(c, "Garantia locatícia carregada", view)
}

func (h *GuaranteeHandler) SelectForDeal(c *gin.Context) {
	tenantID, err := pkgctx.GetTenantID(c.Request.Context())
	if err != nil || tenantID == "" {
		response.Unauthorized(c, "tenant não identificado")
		return
	}
	dealID := c.Param("id")
	if !h.enforceDealScope(c, tenantID, dealID) {
		return
	}
	actorID, _ := pkgctx.GetAccountID(c.Request.Context())
	var req service.SelectGuaranteeRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}
	view, err := h.service.SelectForDeal(c.Request.Context(), tenantID, dealID, actorID, req)
	if err != nil {
		respondGuaranteeError(c, err)
		return
	}
	response.Success(c, "Garantia locatícia salva", view)
}

func (h *GuaranteeHandler) Transition(c *gin.Context) {
	tenantID, err := pkgctx.GetTenantID(c.Request.Context())
	if err != nil || tenantID == "" {
		response.Unauthorized(c, "tenant não identificado")
		return
	}
	dealID := c.Param("id")
	if !h.enforceDealScope(c, tenantID, dealID) {
		return
	}
	var req service.TransitionGuaranteeRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}
	g, err := h.service.Transition(c.Request.Context(), tenantID, dealID, req, h.canApproveGuarantee(c))
	if err != nil {
		respondGuaranteeError(c, err)
		return
	}
	response.Success(c, "Status da garantia atualizado", g)
}

func (h *GuaranteeHandler) SubmitToProvider(c *gin.Context) {
	tenantID, err := pkgctx.GetTenantID(c.Request.Context())
	if err != nil || tenantID == "" {
		response.Unauthorized(c, "tenant não identificado")
		return
	}
	dealID := c.Param("id")
	if !h.enforceDealScope(c, tenantID, dealID) {
		return
	}
	res, g, err := h.service.SubmitToProvider(c.Request.Context(), tenantID, dealID)
	if err != nil {
		respondGuaranteeError(c, err)
		return
	}
	response.Success(c, "Solicitação encaminhada ao provedor", gin.H{
		"result":    res,
		"guarantee": g,
	})
}

func (h *GuaranteeHandler) RunBureauCheck(c *gin.Context) {
	tenantID, err := pkgctx.GetTenantID(c.Request.Context())
	if err != nil || tenantID == "" {
		response.Unauthorized(c, "tenant não identificado")
		return
	}
	dealID := c.Param("id")
	if !h.enforceDealScope(c, tenantID, dealID) {
		return
	}
	var req service.BureauCheckRequest
	if err := c.ShouldBindJSON(&req); err != nil && err.Error() != "EOF" {
		response.ValidationError(c, err.Error())
		return
	}
	res, g, err := h.service.RunBureauCheck(c.Request.Context(), tenantID, dealID, req)
	if err != nil {
		respondGuaranteeError(c, err)
		return
	}
	response.Success(c, "Consulta de bureau registrada", gin.H{
		"result":    res,
		"guarantee": g,
	})
}

func (h *GuaranteeHandler) Activate(c *gin.Context) {
	tenantID, err := pkgctx.GetTenantID(c.Request.Context())
	if err != nil || tenantID == "" {
		response.Unauthorized(c, "tenant não identificado")
		return
	}
	dealID := c.Param("id")
	if !h.enforceDealScope(c, tenantID, dealID) {
		return
	}
	if !h.canApproveGuarantee(c) {
		response.Forbidden(c, guarantee.ErrForbiddenStep.Error())
		return
	}
	var req service.ActivateGuaranteeRequest
	if err := c.ShouldBindJSON(&req); err != nil && err.Error() != "EOF" {
		response.ValidationError(c, err.Error())
		return
	}
	g, err := h.service.Activate(c.Request.Context(), tenantID, dealID, req)
	if err != nil {
		respondGuaranteeError(c, err)
		return
	}
	response.Success(c, "Garantia ativada", g)
}

// GetMyDealGuarantee exposes the sanitized PortalView (no internal rejection
// reasons, bureau refs, or raw provider state) to authenticated portal callers.
func (h *GuaranteeHandler) GetMyDealGuarantee(c *gin.Context) {
	accountID, _ := pkgctx.GetAccountID(c.Request.Context())
	email, _ := pkgctx.GetEmail(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "identidade do cliente não encontrada")
		return
	}
	deals, err := h.dealService.ListBySignerIdentity(c.Request.Context(), accountID, email)
	if err != nil {
		response.InternalError(c, err)
		return
	}
	targetID := c.Param("id")
	var found *deal.Deal
	for _, d := range deals {
		if d.ID == targetID {
			found = d
			break
		}
	}
	if found == nil {
		response.Error(c, http.StatusNotFound, "negócio não encontrado")
		return
	}
	if my := findMyParty(found, accountID, email); my != nil && my.Role == deal.PartyRoleWitness {
		response.Forbidden(c, "garantia locatícia indisponível para este papel")
		return
	}
	view, err := h.service.GetPortalView(c.Request.Context(), found.TenantID, found.ID)
	if err != nil {
		respondGuaranteeError(c, err)
		return
	}
	response.Success(c, "Garantia locatícia do negócio", view)
}
