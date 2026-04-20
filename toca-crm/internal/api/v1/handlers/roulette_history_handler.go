package handlers

import (
	"strconv"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-crm/internal/api/v1/dto"
	"github.com/oginoino/toca/toca-crm/internal/repository/mongodb"
)

type RouletteHistoryHandler struct {
	repo *mongodb.RouletteHistoryRepository
}

func NewRouletteHistoryHandler(repo *mongodb.RouletteHistoryRepository) *RouletteHistoryHandler {
	return &RouletteHistoryHandler{repo: repo}
}

// ListRouletteHistory godoc
// @Summary      List roulette history
// @Description  List roulette history entries for the tenant
// @Tags         leads
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        limit query int false "Limit"
// @Param        offset query int false "Offset"
// @Success      200  {object}  response.Response
// @Failure      403  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /leads/roulette/history [get]
func (h *RouletteHistoryHandler) ListRouletteHistory(c *gin.Context) {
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

	items, total, err := h.repo.List(c.Request.Context(), tenantID, limit, offset)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Roulette history retrieved successfully", gin.H{
		"items": dto.MapRouletteHistoriesToDTO(items),
		"total": total,
		"limit": limit,
		"offset": offset,
	})
}
