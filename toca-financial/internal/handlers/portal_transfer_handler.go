package handlers

import (
	"slices"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/pagination"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-financial/internal/domain/transfer"
	repository "github.com/oginoino/toca/toca-financial/internal/repositories"
	service "github.com/oginoino/toca/toca-financial/internal/services"
)

// PortalTransferHandler exposes /client-portal/transfers/* — endpoints
// que owners (functional_role=cliente) usam para consultar e baixar
// comprovantes dos próprios repasses.
//
// Resolução de propriedade (security guard contra LGPD leak):
//  1. Lê tenant_id + account_id do JWT.
//  2. Resolve via CrossTenantRepository.LeadIDsForAccount() os lead_ids
//     pertencentes a esse account dentro do tenant.
//  3. Antes de retornar qualquer transfer/receipt, valida que
//     transfer.OwnerID está dentro desse conjunto de leads.
//  4. Mismatch → 404 (não vazar existência de transfer de outro owner).
//
// O endpoint admin `/transfers/*` continua existindo (gated por
// `finance:read` + RejectFunctionalRole("cliente")) — esse handler é
// **adicional** e só serve o portal.
type PortalTransferHandler struct {
	transferService *service.TransferService
	crossRepo       repository.CrossTenantRepository
	dealClient      *clients.DealClient
	crmClient       *clients.CrmClient
	tenantCompany   tenantCompanyLookup
}

func (h *PortalTransferHandler) WithTenantCompanyLookup(lookup tenantCompanyLookup) *PortalTransferHandler {
	h.tenantCompany = lookup
	return h
}

func (h *PortalTransferHandler) enrichPortalTransferDTOs(c *gin.Context, dtos []*PortalTransferDTO) {
	if len(dtos) == 0 {
		return
	}
	agencyByTenant := make(map[string]string)
	propByContract := make(map[string]string)
	for _, dto := range dtos {
		if dto == nil || dto.TenantID == "" {
			continue
		}
		if _, seen := agencyByTenant[dto.TenantID]; !seen {
			if h.tenantCompany != nil {
				if name, err := h.tenantCompany.CompanyName(c.Request.Context(), dto.TenantID); err == nil {
					agencyByTenant[dto.TenantID] = strings.TrimSpace(name)
				} else {
					agencyByTenant[dto.TenantID] = ""
				}
			} else {
				agencyByTenant[dto.TenantID] = ""
			}
		}
		dto.AgencyName = agencyByTenant[dto.TenantID]
		if h.dealClient != nil && dto.ContractID != "" {
			key := dto.TenantID + ":" + dto.ContractID
			if _, seen := propByContract[key]; !seen {
				if cdto, err := h.dealClient.GetContract(c.Request.Context(), dto.TenantID, dto.ContractID); err == nil && cdto != nil {
					propByContract[key] = strings.TrimSpace(cdto.PropertyTitle)
				} else {
					propByContract[key] = ""
				}
			}
			dto.PropertyTitle = propByContract[key]
		}
	}
}

func NewPortalTransferHandler(transferService *service.TransferService, crossRepo repository.CrossTenantRepository) *PortalTransferHandler {
	return &PortalTransferHandler{
		transferService: transferService,
		crossRepo:       crossRepo,
	}
}

// SetDealClient é opcional — habilita enrichment do PDF de receipt com
// dados de contract (cliente + título do imóvel).
func (h *PortalTransferHandler) SetDealClient(c *clients.DealClient) {
	h.dealClient = c
}

// SetCrmClient é opcional — habilita enrichment do PDF de receipt com
// nome + documento do owner. Sem ele o PDF degrada para IDs.
func (h *PortalTransferHandler) SetCrmClient(c *clients.CrmClient) {
	h.crmClient = c
}

// canOwnerAccessTransfer checa se o transfer pertence a um lead do
// account_id do caller. Extraído como função pura para facilitar testes
// — não toca em I/O e é o coração do guard LGPD.
func canOwnerAccessTransfer(t *transfer.OwnerTransfer, accountLeadIDs []string) bool {
	if t == nil || t.OwnerID == "" {
		return false
	}
	return slices.Contains(accountLeadIDs, t.OwnerID)
}

// findOwnedTransfer resolves a single transfer belonging to one of the caller's scopes.
func (h *PortalTransferHandler) findOwnedTransfer(c *gin.Context, id string) (*transfer.OwnerTransfer, string, bool) {
	scopes, ok := resolvePortalScopes(c, h.crossRepo, 401)
	if !ok {
		return nil, "", false
	}
	for _, sc := range scopes {
		t, err := h.transferService.GetByID(c.Request.Context(), sc.TenantID, id)
		if err != nil || t == nil {
			continue
		}
		if canOwnerAccessTransfer(t, sc.LeadIDs) {
			return t, sc.TenantID, true
		}
	}
	response.NotFound(c, "transfer not found")
	return nil, "", false
}

// ListMine handles GET /api/v1/client-portal/transfers.
//
// Devolve a lista de repasses cujos owner_id correspondem aos lead_ids
// vinculados ao account_id do caller (resolução via crossRepo).
// Filtros opcionais: ?status, ?year, ?limit, ?offset.
//
// Quando o account não tem leads vinculados (LeadIDsForAccount vazio),
// devolve lista vazia — sem isso o portal aparece "Sem repasses" mesmo
// que o owner ainda esteja sendo configurado pelo admin (transient
// state legítimo).
//
// @Summary      [Portal] List my transfers
// @Description  Owner lista repasses próprios (filtrado por account_id)
// @Tags         client-portal
// @Produce      json
// @Security     BearerAuth
// @Param        status query string false "Filter by status (PENDING, APPROVED, PROCESSED)"
// @Param        year query int false "Filter by reference year (YYYY)"
// @Param        limit query int false "Page size (default 20, max 100)"
// @Param        offset query int false "Page offset (default 0)"
// @Success      200  {object}  response.Response{data=[]transfer.OwnerTransfer}
// @Failure      401  {object}  response.Response
// @Failure      403  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /client-portal/transfers [get]
func (h *PortalTransferHandler) ListMine(c *gin.Context) {
	scopes, ok := resolvePortalScopes(c, h.crossRepo, 401)
	if !ok {
		return
	}
	if len(scopes) == 0 {
		response.Paginated(c, "Transfers retrieved successfully",
			[]*transfer.OwnerTransfer{}, 1, 20, 0)
		return
	}

	filter := transfer.PortalListFilter{
		Status: c.Query("status"),
	}
	if yearStr := c.Query("year"); yearStr != "" {
		if y, err := strconv.Atoi(yearStr); err == nil {
			filter.Year = y
		}
	}
	if limitStr := c.Query("limit"); limitStr != "" {
		if l, err := strconv.ParseInt(limitStr, 10, 64); err == nil {
			filter.Limit = l
		}
	}
	if offsetStr := c.Query("offset"); offsetStr != "" {
		if o, err := strconv.ParseInt(offsetStr, 10, 64); err == nil {
			filter.Offset = o
		}
	}
	normLimit, normOffset, page := pagination.NormalizeOffsetLimit(filter.Limit, filter.Offset, 20, 100)
	filter.Limit = normLimit
	filter.Offset = normOffset

	if len(scopes) == 1 {
		transfers, total, err := h.transferService.ListByOwnerLeadIDs(c.Request.Context(), scopes[0].TenantID, scopes[0].LeadIDs, filter)
		if err != nil {
			respondInternalError(c, err)
			return
		}
		dtos := toPortalTransferDTOs(transfers)
		h.enrichPortalTransferDTOs(c, dtos)
		response.Paginated(c, "Transfers retrieved successfully", dtos, page, int(normLimit), total)
		return
	}

	window := normOffset + normLimit
	if window > maxPortalMergeWindow {
		response.ValidationError(c, "paginação combinada limitada a 1000 itens; refine os filtros")
		return
	}
	subFilter := filter
	subFilter.Offset = 0
	subFilter.Limit = window
	var (
		all   []*transfer.OwnerTransfer
		total int64
	)
	for _, sc := range scopes {
		items, scTotal, err := h.transferService.ListByOwnerLeadIDs(c.Request.Context(), sc.TenantID, sc.LeadIDs, subFilter)
		if err != nil {
			respondInternalError(c, err)
			return
		}
		total += scTotal
		all = append(all, items...)
	}
	slices.SortFunc(all, func(a, b *transfer.OwnerTransfer) int {
		if !a.CreatedAt.Equal(b.CreatedAt) {
			if a.CreatedAt.After(b.CreatedAt) {
				return -1
			}
			return 1
		}
		return strings.Compare(b.ID, a.ID)
	})
	if int(normOffset) >= len(all) {
		all = []*transfer.OwnerTransfer{}
	} else {
		end := int(normOffset + normLimit)
		if end > len(all) {
			end = len(all)
		}
		all = all[normOffset:end]
	}

	dtos := toPortalTransferDTOs(all)
	h.enrichPortalTransferDTOs(c, dtos)
	response.Paginated(c, "Transfers retrieved successfully", dtos, page, int(normLimit), total)
}

// GetMine handles GET /api/v1/client-portal/transfers/:id.
//
// Retorna o transfer apenas se OwnerID pertence ao account do caller.
// Mismatch (ou transfer inexistente) devolve 404 — não distinguir os
// dois evita confirmar a existência de transfers de terceiros.
//
// @Summary      [Portal] Get my transfer by ID
// @Description  Owner busca um repasse próprio (validado por account_id)
// @Tags         client-portal
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Transfer ID"
// @Success      200  {object}  response.Response{data=transfer.OwnerTransfer}
// @Failure      404  {object}  response.Response
// @Router       /client-portal/transfers/{id} [get]
func (h *PortalTransferHandler) GetMine(c *gin.Context) {
	t, _, ok := h.findOwnedTransfer(c, c.Param("id"))
	if !ok {
		return
	}
	dto := toPortalTransferDTO(t)
	h.enrichPortalTransferDTOs(c, []*PortalTransferDTO{dto})
	response.Success(c, "Transfer retrieved successfully", dto)
}

// ReceiptMine handles GET /api/v1/client-portal/transfers/:id/receipt.
//
// Mesma validação de GetMine — só renderiza o PDF se OwnerID pertence
// ao account do caller. Fix direto de #455/#465 (LGPD privacy leak).
//
// @Summary      [Portal] Download my transfer receipt PDF
// @Description  Owner baixa o comprovante do próprio repasse (validado por account_id)
// @Tags         client-portal
// @Produce      application/pdf
// @Security     BearerAuth
// @Param        id path string true "Transfer ID"
// @Success      200  {file}  binary
// @Failure      404  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /client-portal/transfers/{id}/receipt [get]
func (h *PortalTransferHandler) ReceiptMine(c *gin.Context) {
	t, tenantID, ok := h.findOwnedTransfer(c, c.Param("id"))
	if !ok {
		return
	}

	rctx := service.TransferReceiptContext{Transfer: t}
	// Best-effort enrichment (igual ao handler admin) — falhas downstream
	// não devem 500 o receipt do owner; PDF degrada para IDs.
	if h.dealClient != nil && t.ContractID != "" {
		if cdto, derr := h.dealClient.GetContract(c.Request.Context(), tenantID, t.ContractID); derr == nil && cdto != nil {
			rctx.TenantName = cdto.Client
			rctx.PropertyTitle = cdto.PropertyTitle
		}
	}
	if h.crmClient != nil && t.OwnerID != "" {
		if owner, oerr := h.crmClient.GetLead(c.Request.Context(), tenantID, t.OwnerID); oerr == nil && owner != nil {
			rctx.OwnerName = owner.Name
			rctx.OwnerDocument = owner.Documentation
		}
	}

	pdf, err := service.RenderTransferReceiptPDF(rctx)
	if err != nil {
		respondInternalError(c, err)
		return
	}

	c.Header("Content-Type", "application/pdf")
	c.Header("Content-Disposition", "inline; filename=\"comprovante-repasse-"+t.ID+".pdf\"")
	c.Data(200, "application/pdf", pdf)
}
