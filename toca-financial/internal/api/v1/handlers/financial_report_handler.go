package handlers

import (
	"errors"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-financial/internal/domain/report"
	"github.com/oginoino/toca/toca-financial/internal/service"
)

// Force usage of the report package for Swagger.
var _ = report.FinancialSummary{}

type FinancialReportHandler struct {
	service *service.FinancialReportService
}

func NewFinancialReportHandler(svc *service.FinancialReportService) *FinancialReportHandler {
	return &FinancialReportHandler{service: svc}
}

// Summary godoc
// @Summary      Consolidated financial report
// @Description  Tenant-scoped summary of receivables, withdrawals, distributions and delinquency. Optional from/to window (RFC3339 or YYYY-MM-DD).
// @Tags         reports
// @Produce      json
// @Security     BearerAuth
// @Param        from query string false "Period start"
// @Param        to   query string false "Period end"
// @Success      200  {object}  response.Response{data=report.FinancialSummary}
// @Failure      400  {object}  response.Response
// @Failure      403  {object}  response.Response
// @Router       /reports/financial/summary [get]
func (h *FinancialReportHandler) Summary(c *gin.Context) {
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	from, err := parseReportDate(c.Query("from"))
	if err != nil {
		response.ValidationError(c, "invalid 'from' date")
		return
	}
	to, err := parseReportDate(c.Query("to"))
	if err != nil {
		response.ValidationError(c, "invalid 'to' date")
		return
	}
	summary, err := h.service.Summary(c.Request.Context(), tenantID, from, to)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	response.Success(c, "Financial report retrieved", summary)
}

// parseReportDate accepts RFC3339 or YYYY-MM-DD; an empty string means no bound.
func parseReportDate(v string) (*time.Time, error) {
	v = strings.TrimSpace(v)
	if v == "" {
		return nil, nil
	}
	if t, err := time.Parse(time.RFC3339, v); err == nil {
		return &t, nil
	}
	if t, err := time.Parse("2006-01-02", v); err == nil {
		return &t, nil
	}
	return nil, errors.New("invalid date")
}
