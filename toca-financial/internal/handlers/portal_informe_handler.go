package handlers

import (
	"slices"
	"strconv"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-financial/internal/domain/fiscal"
	repository "github.com/oginoino/toca/toca-financial/internal/repositories"
	service "github.com/oginoino/toca/toca-financial/internal/services"
)

// PortalInformeHandler expõe /client-portal/informes/* — endpoints que
// proprietários (functional_role=cliente) usam para consultar e baixar
// o próprio Informe de Rendimentos, base da declaração de IR (#419/#459).
//
// Mesma proteção LGPD do PortalTransferHandler: o account_id da JWT é
// resolvido para o conjunto de lead_ids do caller (via crossRepo) e só
// informes cujo OwnerID pertence a esse conjunto são devolvidos —
// mismatch (ou informe inexistente) responde 404 para não vazar a
// existência de informes de terceiros.
type PortalInformeHandler struct {
	fiscalService *service.FiscalService
	crossRepo     repository.CrossTenantRepository
}

func NewPortalInformeHandler(fiscalService *service.FiscalService, crossRepo repository.CrossTenantRepository) *PortalInformeHandler {
	return &PortalInformeHandler{fiscalService: fiscalService, crossRepo: crossRepo}
}

func (h *PortalInformeHandler) ListMine(c *gin.Context) {
	scopes, ok := resolvePortalScopes(c, h.crossRepo, 401)
	if !ok {
		return
	}
	if len(scopes) == 0 {
		response.Success(c, "Informes retrieved successfully", []*fiscal.Informe{})
		return
	}

	year, _ := strconv.Atoi(c.Query("year"))
	mine := make([]*fiscal.Informe, 0)
	for _, sc := range scopes {
		all, err := h.fiscalService.ListInformes(c.Request.Context(), sc.TenantID, year)
		if err != nil {
			respondInternalError(c, err)
			return
		}
		for _, inf := range all {
			if inf != nil && slices.Contains(sc.LeadIDs, inf.OwnerID) {
				mine = append(mine, inf)
			}
		}
	}
	response.Success(c, "Informes retrieved successfully", mine)
}

// DownloadMine handles GET /api/v1/client-portal/informes/:id/pdf.
//
// Renderiza o PDF do informe apenas se o OwnerID pertence ao account do
// caller. Mismatch (ou informe inexistente) → 404.
//
// @Summary      [Portal] Download my income report PDF
// @Description  Owner baixa o PDF do próprio Informe de Rendimentos (validado por account_id)
// @Tags         client-portal
// @Produce      application/pdf
// @Security     BearerAuth
// @Param        id path string true "Informe ID"
// @Success      200  {file}  binary
// @Failure      404  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /client-portal/informes/{id}/pdf [get]
func (h *PortalInformeHandler) DownloadMine(c *gin.Context) {
	scopes, ok := resolvePortalScopes(c, h.crossRepo, 401)
	if !ok {
		return
	}

	id := c.Param("id")
	var informe *fiscal.Informe
	for _, sc := range scopes {
		candidate, err := h.fiscalService.GetInformeByID(c.Request.Context(), sc.TenantID, id)
		if err != nil || candidate == nil {
			continue
		}
		if slices.Contains(sc.LeadIDs, candidate.OwnerID) {
			informe = candidate
			break
		}
	}
	if informe == nil {
		response.NotFound(c, "informe not found")
		return
	}
	if informe.Status != fiscal.InformeStatusReady {
		response.Error(c, 409, "informe de rendimentos ainda não está disponível para download")
		return
	}

	pdf, err := service.RenderInformePDF(informe)
	if err != nil {
		respondInternalError(c, err)
		return
	}

	c.Header("Content-Disposition", "inline; filename=\"informe-rendimentos-"+strconv.Itoa(informe.Year)+".pdf\"")
	c.Data(200, "application/pdf", pdf)
}
