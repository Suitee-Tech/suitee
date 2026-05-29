package handlers

import (
	"strconv"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/response"
	service "github.com/oginoino/toca/toca-portal/internal/services"
)

type SyncHandler struct {
	syncService *service.SyncService
}

func NewSyncHandler(syncService *service.SyncService) *SyncHandler {
	return &SyncHandler{syncService: syncService}
}

// TriggerSync godoc
// @Summary      Trigger sync
// @Description  Manually trigger a sync run for an integration (rebuilds the feed)
// @Tags         integrations
// @Produce      json
// @Security     BearerAuth
// @Param        id   path      string  true  "Integration ID"
// @Success      200  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /integrations/{id}/sync [post]
func (h *SyncHandler) TriggerSync(c *gin.Context) {
	id := c.Param("id")

	syncRecord, err := h.syncService.TriggerSync(c.Request.Context(), id)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Sync triggered successfully", syncRecord)
}

// ListSyncs godoc
// @Summary      List sync history
// @Description  Return paginated sync history for an integration
// @Tags         integrations
// @Produce      json
// @Security     BearerAuth
// @Param        id      path      string  true   "Integration ID"
// @Param        limit   query     int     false  "Limit (default 20)"
// @Param        offset  query     int     false  "Offset"
// @Success      200     {object}  response.Response
// @Failure      500     {object}  response.Response
// @Router       /integrations/{id}/syncs [get]
func (h *SyncHandler) ListSyncs(c *gin.Context) {
	id := c.Param("id")
	limit, _ := strconv.ParseInt(c.DefaultQuery("limit", "20"), 10, 64)
	offset, _ := strconv.ParseInt(c.DefaultQuery("offset", "0"), 10, 64)

	syncs, total, err := h.syncService.ListSyncs(c.Request.Context(), id, limit, offset)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	page := int((offset / limit) + 1)
	response.Paginated(c, "Syncs retrieved successfully", syncs, page, int(limit), total)
}
