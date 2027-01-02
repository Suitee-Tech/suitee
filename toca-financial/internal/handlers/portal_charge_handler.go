package handlers

import (
	"errors"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/clients"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/pagination"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	gc "github.com/oginoino/toca/toca-financial/internal/domain/gatewayconfig"
	repository "github.com/oginoino/toca/toca-financial/internal/repositories"
	service "github.com/oginoino/toca/toca-financial/internal/services"
)

// PortalChargeHandler expõe /client-portal/charges — endpoint que
// inquilinos e proprietários (functional_role=cliente) usam para
// consultar charges (cobranças e mensalidades).
//
// Resolução de propriedade (LGPD guard):
//  1. Lê tenant_id + account_id do JWT.
//  2. CrossTenantRepository.LeadIDsForAccount() devolve os lead_ids
//     vinculados ao account dentro do tenant.
//  3. ListByLeadIDs filtra charges onde (lead_id ∈ leads) ou
//     (owner_id ∈ leads) — inquilino vê cobranças que paga, owner
//     vê charges dos imóveis que recebe repasse.
//  4. Sem leads vinculados → lista vazia (não vaza nada).
//
// O endpoint admin `/charges/*` continua existindo (gated por
// `finance:read` + RejectFunctionalRole("cliente")); este handler é
// **adicional** e só serve o portal.
type PortalChargeHandler struct {
	chargeService *service.ChargeService
	crossRepo     repository.CrossTenantRepository
	dealClient    *clients.DealClient
	crmClient     *clients.CrmClient
	tenantCompany tenantCompanyLookup
	gatewayRepo   *repository.PaymentGatewayRepository
}

func NewPortalChargeHandler(chargeService *service.ChargeService, crossRepo repository.CrossTenantRepository) *PortalChargeHandler {
	return &PortalChargeHandler{
		chargeService: chargeService,
		crossRepo:     crossRepo,
	}
}

func (h *PortalChargeHandler) SetDealClient(c *clients.DealClient) {
	h.dealClient = c
}

func (h *PortalChargeHandler) SetCrmClient(c *clients.CrmClient) {
	h.crmClient = c
}

func (h *PortalChargeHandler) WithTenantCompanyLookup(lookup tenantCompanyLookup) *PortalChargeHandler {
	h.tenantCompany = lookup
	return h
}

func (h *PortalChargeHandler) WithGatewayRepo(repo *repository.PaymentGatewayRepository) *PortalChargeHandler {
	h.gatewayRepo = repo
	return h
}

func (h *PortalChargeHandler) enrichPortalDTOs(c *gin.Context, dtos []*PortalChargeDTO) {
	if len(dtos) == 0 {
		return
	}
	agencyByTenant := make(map[string]string)
	methodsByTenant := make(map[string][]string)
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
		if _, seen := methodsByTenant[dto.TenantID]; !seen {
			if h.gatewayRepo != nil {
				if cfg, err := h.gatewayRepo.GetDefault(c.Request.Context(), dto.TenantID, gc.EnvProduction); err == nil && cfg != nil {
					methodsByTenant[dto.TenantID] = cfg.EnabledMethods
				} else {
					methodsByTenant[dto.TenantID] = nil
				}
			} else {
				methodsByTenant[dto.TenantID] = nil
			}
		}
		dto.AgencyName = agencyByTenant[dto.TenantID]
		dto.EnabledMethods = methodsByTenant[dto.TenantID]
	}
}

// ListMine handles GET /api/v1/client-portal/charges.
//
// @Summary      [Portal] List my charges
// @Description  Cliente lista charges próprias — tenant_lead (cobranças a pagar) ou owner_lead (charges das próprias propriedades).
// @Tags         client-portal
// @Produce      json
// @Security     BearerAuth
// @Param        status query string false "Filter by status (PENDING, PAID, OVERDUE, CANCELLED)"
// @Param        reference_month query string false "Filter by reference month (YYYY-MM)"
// @Param        limit query int false "Page size (default 20, max 100)"
// @Param        offset query int false "Page offset (default 0)"
// @Success      200  {object}  response.Response{data=[]charge.Charge}
// @Failure      401  {object}  response.Response
// @Failure      403  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /client-portal/charges [get]
func (h *PortalChargeHandler) ListMine(c *gin.Context) {
	scopes, ok := resolvePortalScopes(c, h.crossRepo, 401)
	if !ok {
		return
	}
	if len(scopes) == 0 {
		response.Paginated(c, "Charges retrieved successfully",
			[]*charge.Charge{}, 1, 20, 0)
		return
	}

	status := c.Query("status")
	referenceMonth := c.Query("reference_month")
	limit := int64(0)
	offset := int64(0)
	if v := c.Query("limit"); v != "" {
		if l, parseErr := strconv.ParseInt(v, 10, 64); parseErr == nil {
			limit = l
		}
	}
	if v := c.Query("offset"); v != "" {
		if o, parseErr := strconv.ParseInt(v, 10, 64); parseErr == nil {
			offset = o
		}
	}
	limit, offset, page := pagination.NormalizeOffsetLimit(limit, offset, 20, 100)

	if len(scopes) == 1 {
		charges, total, err := h.chargeService.ListByLeadIDs(c.Request.Context(), scopes[0].TenantID, scopes[0].LeadIDs, status, referenceMonth, limit, offset)
		if err != nil {
			respondInternalError(c, err)
			return
		}
		dtos := toPortalChargeDTOs(charges)
		h.enrichPortalDTOs(c, dtos)
		response.Paginated(c, "Charges retrieved successfully",
			dtos, page, int(limit), total)
		return
	}

	window := offset + limit
	if window > maxPortalMergeWindow {
		response.ValidationError(c, "paginação combinada limitada a 1000 itens; refine os filtros")
		return
	}
	var (
		all   []*charge.Charge
		total int64
	)
	for _, sc := range scopes {
		items, scTotal, err := h.chargeService.ListByLeadIDs(c.Request.Context(), sc.TenantID, sc.LeadIDs, status, referenceMonth, window, 0)
		if err != nil {
			respondInternalError(c, err)
			return
		}
		total += scTotal
		all = append(all, items...)
	}
	slices.SortFunc(all, func(a, b *charge.Charge) int {
		if !a.DueDate.Equal(b.DueDate) {
			if a.DueDate.After(b.DueDate) {
				return -1
			}
			return 1
		}
		return strings.Compare(b.ID, a.ID)
	})
	if int(offset) >= len(all) {
		all = []*charge.Charge{}
	} else {
		end := int(offset + limit)
		if end > len(all) {
			end = len(all)
		}
		all = all[offset:end]
	}

	dtos := toPortalChargeDTOs(all)
	h.enrichPortalDTOs(c, dtos)
	response.Paginated(c, "Charges retrieved successfully", dtos, page, int(limit), total)
}

// GetMine handles GET /api/v1/client-portal/charges/:id.
//
// Devolve uma charge específica apenas se algum dos lead_ids do caller
// aparece em `lead_id` ou `owner_id` da charge. Mismatch retorna 404
// (não 403) para não vazar a existência.
//
// @Summary      [Portal] Get my charge by ID
// @Description  Cliente busca uma charge própria (validada por account_id)
// @Tags         client-portal
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Charge ID"
// @Success      200  {object}  response.Response{data=charge.Charge}
// @Failure      404  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /client-portal/charges/{id} [get]
func (h *PortalChargeHandler) GetMine(c *gin.Context) {
	ch := h.resolveChargeForPortal(c, 401)
	if ch == nil {
		return
	}
	dto := toPortalChargeDTO(ch)
	h.enrichPortalDTOs(c, []*PortalChargeDTO{dto})
	response.Success(c, "Charge retrieved successfully", dto)
}

// canOwnerAccessCharge: true se algum leadID do caller aparece em
// lead_id, tenant_party_id ou owner_id da charge. Função pura para facilitar testes.
func canOwnerAccessCharge(ch *charge.Charge, accountLeadIDs []string) bool {
	if ch == nil || ch.IsSandbox {
		return false
	}
	for _, id := range accountLeadIDs {
		if id == "" {
			continue
		}
		if ch.LeadID == id || ch.TenantPartyID == id || ch.OwnerID == id {
			return true
		}
	}
	return false
}

// resolveChargeForPortal é o helper compartilhado entre GetMine
// e GetReceiptMine — devolve a charge (ou nil + status) já validada
// pela cadeia tenant_id → account_id → lead_ids → ownership da charge.
// Centraliza o LGPD guard: qualquer 404 sai por aqui.
func (h *PortalChargeHandler) resolveChargeForPortal(c *gin.Context, missingAccountStatus int) *charge.Charge {
	ctx := c.Request.Context()
	scopes, ok := resolvePortalScopes(c, h.crossRepo, missingAccountStatus)
	if !ok {
		return nil
	}
	id := c.Param("id")
	for _, sc := range scopes {
		ch, err := h.chargeService.GetByID(ctx, sc.TenantID, id)
		if err != nil || ch == nil {
			continue
		}
		if canOwnerAccessCharge(ch, sc.LeadIDs) {
			return ch
		}
	}
	response.NotFound(c, "charge not found")
	return nil
}

// GetReceiptMine godoc
// @Summary      [Portal] Recibo PDF da charge paga
// @Tags         client-portal
// @Produce      application/pdf
// @Security     BearerAuth
// @Param        id path string true "Charge ID"
// @Success      200 {file} binary
// @Router       /client-portal/charges/{id}/receipt [get]
func (h *PortalChargeHandler) GetReceiptMine(c *gin.Context) {
	scopes, ok := resolvePortalScopes(c, h.crossRepo, 401)
	if !ok {
		return
	}
	id := c.Param("id")
	var (
		ch       *charge.Charge
		tenantID string
		isOwner  bool
	)
	for _, sc := range scopes {
		candidate, err := h.chargeService.GetByID(c.Request.Context(), sc.TenantID, id)
		if err != nil || candidate == nil || candidate.IsSandbox {
			continue
		}
		if canOwnerAccessCharge(candidate, sc.LeadIDs) {
			ch = candidate
			tenantID = sc.TenantID
			isOwner = ch.OwnerID != "" && slices.Contains(sc.LeadIDs, ch.OwnerID)
			break
		}
	}
	if ch == nil {
		response.NotFound(c, "charge not found")
		return
	}
	if ch.Status != charge.StatusPaid && ch.Status != charge.StatusPartiallyPaid {
		response.ValidationError(c, "only paid or partially paid charges have a receipt")
		return
	}
	rctx := service.ChargeReceiptContext{
		Charge:          ch,
		HideAgencySplit: !isOwner,
	}
	if h.tenantCompany != nil && tenantID != "" {
		if org, err := h.tenantCompany.CompanyName(c.Request.Context(), tenantID); err == nil {
			rctx.OrgName = strings.TrimSpace(org)
		}
	}
	if h.dealClient != nil && ch.ContractID != "" && tenantID != "" {
		if cdto, err := h.dealClient.GetContract(c.Request.Context(), tenantID, ch.ContractID); err == nil && cdto != nil {
			rctx.PropertyTitle = cdto.PropertyTitle
			if rctx.PayerName == "" {
				rctx.PayerName = cdto.Client
			}
		}
	}
	if h.crmClient != nil && tenantID != "" {
		payerID := ch.TenantPartyID
		if payerID == "" {
			payerID = ch.LeadID
		}
		if payerID != "" {
			if payer, err := h.crmClient.GetLead(c.Request.Context(), tenantID, payerID); err == nil && payer != nil {
				rctx.PayerName = payer.Name
				rctx.PayerDocument = payer.Documentation
			}
		}
		if ch.OwnerID != "" {
			if owner, err := h.crmClient.GetLead(c.Request.Context(), tenantID, ch.OwnerID); err == nil && owner != nil {
				rctx.OwnerName = owner.Name
				rctx.OwnerDocument = owner.Documentation
			}
		}
	}
	pdf, err := service.RenderChargeReceiptPDF(rctx)
	if err != nil {
		respondInternalError(c, err)
		return
	}
	c.Header("Content-Disposition", "inline; filename=\"recibo-"+ch.ID+".pdf\"")
	c.Data(200, "application/pdf", pdf)
}

// RequestLink handles POST /api/v1/client-portal/charges/:id/request-link.
// Persists a rate-limited reissue request so agency staff can emit a fresh
// payment link without letting clients directly invoke PSP write APIs.
func (h *PortalChargeHandler) RequestLink(c *gin.Context) {
	ch := h.resolveChargeForPortal(c, 401)
	if ch == nil {
		return
	}
	actorID, _ := pkgcontext.GetAccountID(c.Request.Context())
	reqAt, already, err := h.chargeService.RequestPaymentLinkReissue(c.Request.Context(), ch.TenantID, ch.ID, actorID, time.Now().UTC())
	if err != nil {
		if errors.Is(err, charge.ErrNotFound) {
			response.NotFound(c, "charge not found")
			return
		}
		if errors.Is(err, charge.ErrConcurrentModification) {
			response.ErrorWithCode(c, http.StatusConflict, "revision_conflict", "charge was updated concurrently; try again", nil)
			return
		}
		response.ErrorWithCode(c, http.StatusConflict, "charge_closed", err.Error(), nil)
		return
	}
	if !already {
		audit.Record(c.Request.Context(), audit.Entry{
			Action:     "charge.link_reissue_requested",
			EntityType: "Charge",
			EntityID:   ch.ID,
			After:      map[string]any{"link_reissue_requested_at": reqAt},
			Metadata:   map[string]any{"requested_by_account": actorID, "source": "client_portal"},
		})
	}
	response.Success(c, "Solicitação registrada", gin.H{
		"charge_id":                 ch.ID,
		"link_reissue_requested_at": reqAt,
		"already_requested":         already,
	})
}

// strconv kept imported via go's removeUnused detection — already referenced above.
var _ = strconv.Itoa
