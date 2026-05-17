package handlers

import (
	"strconv"
	"time"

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

	filter := lead.RouletteAuditFilter{
		Limit:    limit,
		Offset:   offset,
		Action:   c.Query("action"),
		TargetID: c.Query("target_id"),
	}
	if raw := c.Query("from"); raw != "" {
		if t, err := parseAuditDate(raw); err == nil {
			filter.From = &t
		}
	}
	if raw := c.Query("to"); raw != "" {
		if t, err := parseAuditDate(raw); err == nil {
			// Inclui o dia inteiro quando o cliente passou "YYYY-MM-DD".
			if len(raw) == 10 {
				eod := t.Add(24*time.Hour - time.Nanosecond)
				filter.To = &eod
			} else {
				filter.To = &t
			}
		}
	}

	items, total, err := h.repo.List(c.Request.Context(), tenantID, filter)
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

// parseAuditDate aceita "YYYY-MM-DD" (interpretado como meia-noite UTC)
// ou RFC3339. Mantém compatibilidade com clientes que mandam date pickers
// nativos do browser (HTML <input type="date">).
func parseAuditDate(raw string) (time.Time, error) {
	if len(raw) == 10 {
		return time.Parse("2006-01-02", raw)
	}
	return time.Parse(time.RFC3339, raw)
}
