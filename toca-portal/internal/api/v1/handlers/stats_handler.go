package handlers

import (
	"strconv"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-portal/internal/domain/lead"
	"github.com/oginoino/toca/toca-portal/internal/service"
)

type StatsHandler struct {
	integService *service.IntegrationService
	leadRepo     lead.Repository
}

func NewStatsHandler(integService *service.IntegrationService, leadRepo lead.Repository) *StatsHandler {
	return &StatsHandler{
		integService: integService,
		leadRepo:     leadRepo,
	}
}

// Dashboard returns overview stats for portal integrations
func (h *StatsHandler) Dashboard(c *gin.Context) {
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		accountID, accountErr := context.GetAccountID(c.Request.Context())
		if accountErr != nil {
			response.Forbidden(c, "user context required")
			return
		}
		tenantID = accountID
	}

	// Get integrations
	integrations, err := h.integService.ListByTenant(c.Request.Context(), tenantID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	// Get lead stats by portal
	ctx := c.Request.Context()
	totalLeadsCount, leadStats, err := h.leadRepo.GetStats(ctx, tenantID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	// Build dashboard response
	portalStats := make([]gin.H, 0)
	for _, integ := range integrations {
		portalStats = append(portalStats, gin.H{
			"id":               integ.ID,
			"portal":           integ.Portal,
			"status":           integ.Status,
			"last_sync_at":     integ.LastSyncAt,
			"last_sync_status": integ.LastSyncStatus,
			"sync_frequency":   integ.SyncFrequency,
			"leads_count":      leadStats[string(integ.Portal)],
			"error_message":    integ.ErrorMessage,
		})
	}

	totalLeads := int64(0)
	for _, count := range leadStats {
		totalLeads += count
	}
	if totalLeadsCount > totalLeads {
		totalLeads = totalLeadsCount
	}

	response.Success(c, "Dashboard retrieved successfully", gin.H{
		"integrations":       portalStats,
		"total_integrations": len(integrations),
		"total_leads":        totalLeads,
		"leads_by_portal":    leadStats,
	})
}

// PortalLeads returns all portal leads for a tenant
func (h *StatsHandler) PortalLeads(c *gin.Context) {
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		accountID, accountErr := context.GetAccountID(c.Request.Context())
		if accountErr != nil {
			response.Forbidden(c, "user context required")
			return
		}
		tenantID = accountID
	}

	limit, _ := strconv.ParseInt(c.DefaultQuery("limit", "20"), 10, 64)
	offset, _ := strconv.ParseInt(c.DefaultQuery("offset", "0"), 10, 64)

	leads, total, err := h.leadRepo.ListByTenant(c.Request.Context(), tenantID, limit, offset)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	page := int((offset / limit) + 1)
	response.Paginated(c, "Portal leads retrieved successfully", leads, page, int(limit), total)
}

// LeadsByIntegration returns leads for a specific integration
func (h *StatsHandler) LeadsByIntegration(c *gin.Context) {
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		accountID, accountErr := context.GetAccountID(c.Request.Context())
		if accountErr != nil {
			response.Forbidden(c, "user context required")
			return
		}
		tenantID = accountID
	}

	id := c.Param("id")
	limit, _ := strconv.ParseInt(c.DefaultQuery("limit", "20"), 10, 64)
	offset, _ := strconv.ParseInt(c.DefaultQuery("offset", "0"), 10, 64)

	leads, total, err := h.leadRepo.ListByIntegration(c.Request.Context(), tenantID, id, limit, offset)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	page := int((offset / limit) + 1)
	response.Paginated(c, "Portal leads retrieved successfully", leads, page, int(limit), total)
}
