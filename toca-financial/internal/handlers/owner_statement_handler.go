package handlers

import (
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	repository "github.com/oginoino/toca/toca-financial/internal/repositories"
	service "github.com/oginoino/toca/toca-financial/internal/services"
)

// OwnerStatementHandler expõe o demonstrativo mensal consolidado por
// proprietário. Existem dois sabores:
//   - Admin: GET /owner-statements/:ownerLeadId?year=&month=&format=
//     (finance:read)
//   - Portal: GET /client-portal/owner-statements?year=&month=&format=
//     (sem :ownerLeadId — resolve via crossRepo.LeadIDsForAccount; quando
//     o account é dono de N leads, soma todos).
type OwnerStatementHandler struct {
	service   *service.OwnerStatementService
	crossRepo repository.CrossTenantRepository
	// tenantCompany resolve o nome real da imobiliária no cabeçalho do PDF.
	// Opcional: sem ele o renderer omite o emissor, nunca usa marca fixa.
	tenantCompany tenantCompanyLookup
	// crmClient resolve nome/documento do proprietário. Opcional e nil-safe.
	crmClient crmLeadLookup
}

func NewOwnerStatementHandler(s *service.OwnerStatementService, crossRepo repository.CrossTenantRepository) *OwnerStatementHandler {
	return &OwnerStatementHandler{service: s, crossRepo: crossRepo}
}

// WithTenantCompanyLookup injeta o resolvedor do nome da imobiliária logada.
func (h *OwnerStatementHandler) WithTenantCompanyLookup(lookup tenantCompanyLookup) *OwnerStatementHandler {
	h.tenantCompany = lookup
	return h
}

// WithCRMClient injeta o cliente usado para nome/documento do proprietário.
func (h *OwnerStatementHandler) WithCRMClient(c crmLeadLookup) *OwnerStatementHandler {
	h.crmClient = c
	return h
}

// GetAdmin godoc
// @Summary      Get monthly owner statement (admin)
// @Tags         owner-statements
// @Produce      json
// @Security     BearerAuth
// @Param        ownerLeadId path string true "Owner lead ID"
// @Param        year query int true "Year"
// @Param        month query int true "Month (1-12)"
// @Param        format query string false "json | pdf (default json)"
// @Success      200 {object} response.Response{data=service.MonthlyStatement}
// @Failure      400 {object} response.Response
// @Failure      403 {object} response.Response
// @Failure      500 {object} response.Response
// @Router       /owner-statements/{ownerLeadId} [get]
func (h *OwnerStatementHandler) GetAdmin(c *gin.Context) {
	ctx := c.Request.Context()
	tenantID, err := context.GetTenantID(ctx)
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	ownerLeadID := c.Param("ownerLeadId")
	if ownerLeadID == "" {
		response.ValidationError(c, "ownerLeadId is required")
		return
	}
	year, month, err := parseYearMonth(c)
	if err != nil {
		response.ValidationError(c, err.Error())
		return
	}
	stmt, err := h.service.GenerateMonthly(ctx, tenantID, ownerLeadID, year, month)
	if err != nil {
		respondInternalError(c, err)
		return
	}
	h.respondStatement(c, stmt)
}

// GetMine godoc — portal endpoint: caller is the owner (auth account).
// Soma todos os leads vinculados ao account_id do JWT no tenant.
// @Summary      Get monthly owner statement (my)
// @Tags         portal
// @Produce      json
// @Security     BearerAuth
// @Param        year query int true "Year"
// @Param        month query int true "Month (1-12)"
// @Param        format query string false "json | pdf"
// @Success      200 {object} response.Response{data=service.MonthlyStatement}
// @Failure      400 {object} response.Response
// @Failure      403 {object} response.Response
// @Failure      500 {object} response.Response
// @Router       /client-portal/owner-statements [get]
func (h *OwnerStatementHandler) GetMine(c *gin.Context) {
	ctx := c.Request.Context()
	accountID, _ := context.GetAccountID(ctx)
	scopes, ok := resolvePortalScopes(c, h.crossRepo, 403)
	if !ok {
		return
	}
	if len(scopes) == 0 {
		// LGPD: sem leads vinculados ao account → 200 com statement vazio
		// para não vazar a existência (ou não) de owner-id no tenant.
		response.Success(c, "No owner leads found for this account", []any{})
		return
	}
	year, month, err := parseYearMonth(c)
	if err != nil {
		response.ValidationError(c, err.Error())
		return
	}
	var first *service.MonthlyStatement
	seenTenants := map[string]bool{}
	seenContracts := map[string]bool{}
	seenBills := map[string]bool{}
	for _, sc := range scopes {
		for _, lid := range sc.LeadIDs {
			stmt, err := h.service.GenerateMonthly(ctx, sc.TenantID, lid, year, month)
			if err != nil {
				respondInternalError(c, err)
				return
			}
			seenTenants[sc.TenantID] = true
			hasNewContract := false
			for _, tr := range stmt.Transfers {
				if tr == nil || tr.ContractID == "" {
					continue
				}
				key := sc.TenantID + ":" + tr.ContractID
				if !seenContracts[key] {
					seenContracts[key] = true
					hasNewContract = true
				}
			}
			if first == nil {
				for _, b := range stmt.ManagedBills {
					seenBills[b.ID] = true
				}
				first = stmt
				continue
			}
			first.GrossRent += stmt.GrossRent
			first.AdminFeeAmount += stmt.AdminFeeAmount
			first.MaintenanceDeductions += stmt.MaintenanceDeductions
			first.OtherDeductions += stmt.OtherDeductions
			first.NetAmount += stmt.NetAmount
			first.IntermediationAmount += stmt.IntermediationAmount
			first.IntermediationCommissionFundedAmount += stmt.IntermediationCommissionFundedAmount
			first.OwnerBalanceTotal += stmt.OwnerBalanceTotal
			first.ReservedAmount += stmt.ReservedAmount
			first.BlockedAmount += stmt.BlockedAmount
			first.AvailableAmount += stmt.AvailableAmount
			first.BalanceCoveredCount += stmt.BalanceCoveredCount
			for _, b := range stmt.ManagedBills {
				if seenBills[b.ID] {
					continue
				}
				seenBills[b.ID] = true
				first.ManagedBills = append(first.ManagedBills, b)
				if b.Status != "CANCELLED" {
					first.ManagedBillsTotal += b.Amount
				}
			}
			if hasNewContract {
				first.IntermediationOutstandingAmount += stmt.IntermediationOutstandingAmount
				first.JournalTotals.Revenue += stmt.JournalTotals.Revenue
				first.JournalTotals.OwnerPayable += stmt.JournalTotals.OwnerPayable
				first.JournalTotals.AccountsReceivable += stmt.JournalTotals.AccountsReceivable
				first.JournalTotals.Cash += stmt.JournalTotals.Cash
			}
			first.Transfers = append(first.Transfers, stmt.Transfers...)
		}
	}
	if first == nil {
		response.Success(c, "No owner leads found for this account", []any{})
		return
	}
	first.RebuildFlowSummaries()
	// OwnerLeadID na resposta agregada vira o do account (não há um
	// único lead "primário"); quando há mais de uma imobiliária, zera TenantID
	// para não imprimir o nome de uma agência como se cobrisse todas.
	if len(seenTenants) > 1 {
		first.TenantID = ""
	}
	first.OwnerLeadID = "account:" + accountID
	h.respondStatementForPortal(c, first, len(seenTenants) == 1)
}

// GetBalance godoc
// @Summary      Get current owner balance (admin widget)
// @Tags         owner-statements
// @Produce      json
// @Security     BearerAuth
// @Param        ownerLeadId path string true "Owner lead ID"
// @Success      200 {object} response.Response{data=service.OwnerBalanceSummary}
// @Failure      400 {object} response.Response
// @Failure      403 {object} response.Response
// @Failure      500 {object} response.Response
// @Router       /owner-statements/{ownerLeadId}/balance [get]
func (h *OwnerStatementHandler) GetBalance(c *gin.Context) {
	ctx := c.Request.Context()
	tenantID, err := context.GetTenantID(ctx)
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	ownerLeadID := c.Param("ownerLeadId")
	if ownerLeadID == "" {
		response.ValidationError(c, "ownerLeadId is required")
		return
	}
	summary, err := h.service.LatestBalance(ctx, tenantID, ownerLeadID)
	if err != nil {
		respondInternalError(c, err)
		return
	}
	response.Success(c, "Owner balance retrieved successfully", summary)
}

func (h *OwnerStatementHandler) respondStatement(c *gin.Context, stmt *service.MonthlyStatement) {
	h.respondStatementWithOptions(c, stmt, false, true)
}

func (h *OwnerStatementHandler) respondStatementForPortal(c *gin.Context, stmt *service.MonthlyStatement, singleTenant bool) {
	h.respondStatementWithOptions(c, stmt, true, singleTenant)
}

func (h *OwnerStatementHandler) respondStatementWithOptions(c *gin.Context, stmt *service.MonthlyStatement, portalView bool, singleTenant bool) {
	format := strings.ToLower(strings.TrimSpace(c.Query("format")))
	if format == "" {
		format = "json"
	}
	if format == "json" {
		if portalView {
			response.Success(c, "Owner statement retrieved successfully", toPortalMonthlyStatementDTO(stmt))
			return
		}
		response.Success(c, "Owner statement retrieved successfully", stmt)
		return
	}
	if format != "pdf" {
		response.ValidationError(c, "unsupported format; expected json | pdf")
		return
	}
	rctx := service.OwnerStatementPDFContext{Statement: stmt}
	if tenantID, err := context.GetTenantID(c.Request.Context()); err == nil && singleTenant {
		// Best-effort: o nome da imobiliária é enriquecimento; se a leitura
		// falhar, o renderer omite o emissor em vez de imprimir "Toca".
		if h.tenantCompany != nil {
			if name, lookupErr := h.tenantCompany.CompanyName(c.Request.Context(), tenantID); lookupErr == nil {
				rctx.OrgName = name
			}
		}
		if h.crmClient != nil && stmt.OwnerLeadID != "" && !strings.HasPrefix(stmt.OwnerLeadID, "account:") {
			if owner, ownerErr := h.crmClient.GetLead(c.Request.Context(), tenantID, stmt.OwnerLeadID); ownerErr == nil && owner != nil {
				rctx.OwnerName = owner.Name
				rctx.OwnerDocument = owner.Documentation
			}
		}
	}
	pdf, err := service.RenderMonthlyOwnerStatementPDF(rctx)
	if err != nil {
		respondInternalError(c, err)
		return
	}
	c.Header("Content-Disposition", fmt.Sprintf("inline; filename=\"demonstrativo-%s.pdf\"", stmt.ReferenceMonth))
	c.Data(http.StatusOK, "application/pdf", pdf)
}

func parseYearMonth(c *gin.Context) (int, int, error) {
	year, _ := strconv.Atoi(c.Query("year"))
	month, _ := strconv.Atoi(c.Query("month"))
	if year < 2020 || year > 2100 {
		return 0, 0, errors.New("year must be between 2020 and 2100")
	}
	if month < 1 || month > 12 {
		return 0, 0, errors.New("month must be between 1 and 12")
	}
	return year, month, nil
}
