package handlers

import (
	"strconv"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-crm/internal/api/v1/dto"
	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
)

type RouletteAuditHandler struct {
	repo lead.RouletteAuditRepository
}

func NewRouletteAuditHandler(repo lead.RouletteAuditRepository) *RouletteAuditHandler {
	return &RouletteAuditHandler{repo: repo}
}

func (h *RouletteAuditHandler) ListRouletteAudit(c *gin.Context) {
	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		accountID, accountErr := pkgcontext.GetAccountID(c.Request.Context())
		if accountErr != nil {
			response.Forbidden(c, "user context required")
			return
		}
		tenantID = accountID
	}

	limit, _ := strconv.ParseInt(c.DefaultQuery("limit", "50"), 10, 64)
	offset, _ := strconv.ParseInt(c.DefaultQuery("offset", "0"), 10, 64)
	action := c.Query("action")

	items, total, err := h.repo.List(c.Request.Context(), tenantID, limit, offset, action)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Roulette audit retrieved successfully", gin.H{
		"items":  dto.MapRouletteAuditsToDTO(items),
		"total":  total,
		"limit":  limit,
		"offset": offset,
	})
}

