package handlers

import (
	"strconv"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-portal/internal/service"
)

type SyncHandler struct {
	syncService *service.SyncService
}

func NewSyncHandler(syncService *service.SyncService) *SyncHandler {
	return &SyncHandler{syncService: syncService}
}

// TriggerSync manually triggers a sync for an integration
func (h *SyncHandler) TriggerSync(c *gin.Context) {
	id := c.Param("id")

	syncRecord, err := h.syncService.TriggerSync(c.Request.Context(), id)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Sync triggered successfully", syncRecord)
}

// ListSyncs returns sync history for an integration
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
