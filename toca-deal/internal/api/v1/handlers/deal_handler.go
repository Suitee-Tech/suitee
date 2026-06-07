package handlers

import (
	"encoding/base64"
	"errors"
	"fmt"
	"mime/multipart"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/pkg/validation"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	"github.com/oginoino/toca/toca-deal/internal/domain/portal"
	repository "github.com/oginoino/toca/toca-deal/internal/repositories"
	service "github.com/oginoino/toca/toca-deal/internal/services"
)

// Force usage of deal package for Swagger
var _ = deal.Deal{}

type DealHandler struct {
	service            *service.DealService
	contractService    *service.ContractService
	permissionProvider auth.PermissionProvider
}

func NewDealHandler(service *service.DealService) *DealHandler {
	return &DealHandler{service: service}
}

// WithContractService is optional wiring used by the client portal signature
// endpoint, which needs to cross domains (deal access check + contract +
// envelope projection). Kept as a setter so other call sites don't have to
// thread an extra dep.
func (h *DealHandler) WithContractService(cs *service.ContractService) *DealHandler {
	h.contractService = cs
	return h
}

// WithPermissionProvider wires the permission catalog used by the
// approval gate (#416) in UpdateStatus. Optional — quando ausente, o
// gate degrada para "approval sempre permitido" (compatível com testes
// e dev local). Em produção routes.go injeta o CorePermissionProvider.
func (h *DealHandler) WithPermissionProvider(p auth.PermissionProvider) *DealHandler {
	h.permissionProvider = p
	return h
}

type ClientPortalDealDTO struct {
	*deal.Deal
	MyPartyID string         `json:"my_party_id,omitempty"`
	MyRole    deal.PartyRole `json:"my_role,omitempty"`
}

func findMyParty(d *deal.Deal, accountID, email string) *deal.Party {
	if d == nil {
		return nil
	}

	if accountID != "" {
		for i := range d.Parties {
			if d.Parties[i].AccountID == accountID {
				return &d.Parties[i]
			}
		}
	}
	if email != "" {
		for i := range d.Parties {
			if strings.EqualFold(d.Parties[i].Email, email) {
				return &d.Parties[i]
			}
		}
	}

	if accountID != "" || email != "" {
		for _, s := range d.Signers {
			if accountID != "" && s.AccountID == accountID {
				for i := range d.Parties {
					if d.Parties[i].ID == s.ID {
						return &d.Parties[i]
					}
				}
			}
			if email != "" && strings.EqualFold(s.Email, email) {
				for i := range d.Parties {
					if d.Parties[i].ID == s.ID {
						return &d.Parties[i]
					}
				}
			}
		}
	}

	return nil
}

func dealForPortal(d *deal.Deal, my *deal.Party) *deal.Deal {
	if d == nil {
		return nil
	}
	copyDeal := *d
	if my == nil {
		copyDeal.Parties = nil
		return &copyDeal
	}

	parties := make([]deal.Party, 0, 3)
	myCopy := *my
	parties = append(parties, myCopy)

	customerRole := deal.PartyRoleTenant
	if copyDeal.Type == deal.TypeSale {
		customerRole = deal.PartyRoleBuyer
	}

	addIfNotExists := func(p *deal.Party) {
		if p == nil {
			return
		}
		for i := range parties {
			if parties[i].ID == p.ID {
				return
			}
		}
		parties = append(parties, *p)
	}

	switch my.Role {
	case deal.PartyRoleOwner:
		addIfNotExists(copyDeal.PrimaryByRole(customerRole))
	case deal.PartyRoleTenant, deal.PartyRoleBuyer:
		addIfNotExists(copyDeal.PrimaryByRole(deal.PartyRoleOwner))
	default:
		addIfNotExists(copyDeal.PrimaryByRole(customerRole))
		addIfNotExists(copyDeal.PrimaryByRole(deal.PartyRoleOwner))
	}

	copyDeal.Parties = parties
	return &copyDeal
}

func (h *DealHandler) scopedBrokerID(c *gin.Context) (string, string, error) {
	userProfile, _ := context.GetUserPermission(c.Request.Context())
	accountID, err := context.GetAccountID(c.Request.Context())
	if err != nil {
		return "", "", err
	}
	if userProfile != "admin" && userProfile != "owner" && userProfile != "manager" {
		return accountID, accountID, nil
	}
	return "", accountID, nil
}

type CreateDealRequest struct {
	Type              deal.Type `json:"type" binding:"required"`
	PropertyID        string    `json:"property_id" binding:"required"`
	OwnerID           string    `json:"owner_id" binding:"required"`
	CustomerID        string    `json:"customer_id" binding:"required"` // Lead/Client ID (buyer or tenant)
	LeadID            string    `json:"lead_id,omitempty"`              // Explicit lead reference (optional, defaults to CustomerID)
	BrokerID          string    `json:"broker_id" binding:"required"`
	Value             float64   `json:"value" binding:"required,gt=0"`
	CustomerName      string    `json:"customer_name,omitempty"`
	CustomerEmail     string    `json:"customer_email,omitempty"`
	CustomerAccountID string    `json:"customer_account_id,omitempty"`
	CustomerRole      string    `json:"customer_role,omitempty"` // e.g., "comprador", "locatario", "inquilino"
	// Owner identity hints — when the caller already has the property owner's
	// lead profile loaded (e.g. the captação leads list in the CRM), passing
	// these fields lets us populate the owner Party directly instead of relying
	// on a service-to-service CRM lookup that may fail silently (missing
	// INTERNAL_API_KEY, CRM_SERVICE_URL, network).
	OwnerName      string               `json:"owner_name,omitempty"`
	OwnerEmail     string               `json:"owner_email,omitempty"`
	OwnerPhone     string               `json:"owner_phone,omitempty"`
	OwnerDocument  string               `json:"owner_document,omitempty"`
	OwnerAccountID string               `json:"owner_account_id,omitempty"`
	Parties        []CreatePartyRequest `json:"parties,omitempty"`
}

type CreatePartyRequest struct {
	LeadID           string                    `json:"lead_id,omitempty"`
	AccountID        string                    `json:"account_id,omitempty"`
	Name             string                    `json:"name,omitempty"`
	Email            string                    `json:"email,omitempty"`
	Phone            string                    `json:"phone,omitempty"`
	Document         string                    `json:"document,omitempty"`
	Kind             deal.PartyKind            `json:"kind,omitempty"`
	Role             deal.PartyRole            `json:"role" binding:"required"`
	SpouseOfPartyID  string                    `json:"spouse_of_party_id,omitempty"`
	NoSpouseDeclared bool                      `json:"no_spouse_declared,omitempty"`
	Representation   *deal.PartyRepresentation `json:"representation,omitempty"`
	SharePct         float64                   `json:"share_pct,omitempty"`
	IsPrimary        bool                      `json:"is_primary,omitempty"`
}

type UpdateStatusRequest struct {
	Status deal.Status `json:"status" binding:"required"`
	Notes  string      `json:"notes"`
}

// Create godoc
// @Summary      Create deal
// @Description  Create a new deal
// @Tags         deals
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        request body handlers.CreateDealRequest true "Create Deal Request"
// @Success      201  {object}  response.Response{data=deal.Deal}
// @Failure      400  {object}  response.Response
// @Failure      403  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /deals [post]
func (h *DealHandler) Create(c *gin.Context) {
	var req CreateDealRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	leadID := req.LeadID
	if leadID == "" {
		leadID = req.CustomerID // default: lead ID = customer ID
	}

	ownerHints := service.PartyProfileHints{
		Name:      req.OwnerName,
		Email:     req.OwnerEmail,
		Phone:     req.OwnerPhone,
		Document:  req.OwnerDocument,
		AccountID: req.OwnerAccountID,
	}

	// Co-brokering gate: when the deal references a property/lead owned by a
	// partner company, the service takes the cross-tenant branch and requires
	// the caller to hold `shared_content:operate`. We evaluate the permission
	// here (the service is HTTP-agnostic) and hand it down — the service only
	// enforces it when the cross-tenant branch is actually taken, so a normal
	// same-tenant deal is never blocked by a missing shared_content:operate.
	allowCrossTenantOperate := false
	if h.permissionProvider != nil {
		allowCrossTenantOperate = auth.HasPermission(c, h.permissionProvider, "shared_content:operate")
	}

	var d *deal.Deal
	if len(req.Parties) > 0 {
		parties := make([]deal.Party, 0, len(req.Parties))
		for _, p := range req.Parties {
			role := p.Role
			if req.Type == deal.TypeRent && role == deal.PartyRoleBuyer {
				role = deal.PartyRoleTenant
			}
			parties = append(parties, deal.Party{
				LeadID:    p.LeadID,
				AccountID: p.AccountID,
				Name:      p.Name,
				Email:     p.Email,
				Phone:     p.Phone,
				Document:  p.Document,
				Kind:      p.Kind,
				Role:      role,
				SharePct:  p.SharePct,
				IsPrimary: p.IsPrimary,
			})
		}
		d, err = h.service.CreateWithParties(
			c.Request.Context(),
			req.Type,
			req.PropertyID,
			req.OwnerID,
			req.CustomerID,
			req.BrokerID,
			leadID,
			req.Value,
			tenantID,
			parties,
			ownerHints,
			allowCrossTenantOperate,
		)
	} else {
		d, err = h.service.Create(
			c.Request.Context(),
			req.Type,
			req.PropertyID,
			req.OwnerID,
			req.CustomerID,
			req.BrokerID,
			leadID,
			req.Value,
			tenantID,
			req.CustomerName,
			req.CustomerEmail,
			req.CustomerAccountID,
			req.CustomerRole,
			ownerHints,
			allowCrossTenantOperate,
		)
	}
	if err != nil {
		switch {
		case strings.HasPrefix(err.Error(), "invalid party role") || strings.HasPrefix(err.Error(), "invalid signatory role"):
			response.ValidationError(c, err.Error())
		case errors.Is(err, service.ErrCrossTenantResourceDenied), errors.Is(err, service.ErrSharedContentOperateDenied):
			response.Forbidden(c, err.Error())
		default:
			response.InternalServerError(c, err.Error())
		}
		return
	}

	response.Created(c, "Deal created successfully", d)
}

// List godoc
// @Summary      List deals
// @Description  List deals with pagination
// @Tags         deals
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        limit query int false "Limit"
// @Param        offset query int false "Offset"
// @Success      200  {object}  response.Response{data=[]deal.Deal}
// @Failure      403  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /deals [get]
func (h *DealHandler) List(c *gin.Context) {
	limit, err := strconv.ParseInt(c.DefaultQuery("limit", "10"), 10, 64)
	if err != nil || limit <= 0 {
		limit = 10
	}
	offset, err := strconv.ParseInt(c.DefaultQuery("offset", "0"), 10, 64)
	if err != nil || offset < 0 {
		offset = 0
	}

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	brokerID, _, err := h.scopedBrokerID(c)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}

	customerIDs := make([]string, 0)
	if v := c.Query("customer_id"); v != "" {
		customerIDs = append(customerIDs, strings.TrimSpace(v))
	}
	if v := c.Query("customer_ids"); v != "" {
		for _, part := range strings.Split(v, ",") {
			part = strings.TrimSpace(part)
			if part != "" {
				customerIDs = append(customerIDs, part)
			}
		}
	}
	if len(customerIDs) > 0 {
		seen := map[string]struct{}{}
		uniq := make([]string, 0, len(customerIDs))
		for _, id := range customerIDs {
			if id == "" {
				continue
			}
			if _, ok := seen[id]; ok {
				continue
			}
			seen[id] = struct{}{}
			uniq = append(uniq, id)
		}
		customerIDs = uniq
	}

	parseTime := func(v string) (*time.Time, error) {
		v = strings.TrimSpace(v)
		if v == "" {
			return nil, nil
		}
		if t, err := time.Parse(time.RFC3339Nano, v); err == nil {
			return &t, nil
		}
		if t, err := time.Parse(time.RFC3339, v); err == nil {
			return &t, nil
		}
		if t, err := time.Parse("2006-01-02", v); err == nil {
			return &t, nil
		}
		return nil, fmt.Errorf("invalid time")
	}

	parseFloatPtr := func(v string) (*float64, error) {
		v = strings.TrimSpace(v)
		if v == "" {
			return nil, nil
		}
		f, err := strconv.ParseFloat(v, 64)
		if err != nil {
			return nil, err
		}
		return &f, nil
	}

	createdFrom, err := parseTime(c.Query("created_from"))
	if err != nil {
		response.ValidationError(c, "invalid created_from value")
		return
	}
	createdTo, err := parseTime(c.Query("created_to"))
	if err != nil {
		response.ValidationError(c, "invalid created_to value")
		return
	}
	minValue, err := parseFloatPtr(c.Query("min_value"))
	if err != nil {
		response.ValidationError(c, "invalid min_value value")
		return
	}
	maxValue, err := parseFloatPtr(c.Query("max_value"))
	if err != nil {
		response.ValidationError(c, "invalid max_value value")
		return
	}

	var dealStatus deal.Status
	if v := strings.TrimSpace(c.Query("status")); v != "" {
		dealStatus = deal.Status(strings.ToUpper(v))
	}
	var dealType deal.Type
	if v := strings.TrimSpace(c.Query("type")); v != "" {
		switch strings.ToLower(v) {
		case "sale", "venda", "vend":
			dealType = deal.TypeSale
		case "rent", "locacao", "locação":
			dealType = deal.TypeRent
		default:
			dealType = deal.Type(strings.ToUpper(v))
		}
	}

	filter := deal.DealFilter{
		Limit:  limit,
		Offset: offset,

		Status: dealStatus,
		Type:   dealType,

		MinValue: minValue,
		MaxValue: maxValue,

		PropertyID:      c.Query("property_id"),
		PropertyAddress: c.Query("property_address"),

		PartyName:  c.Query("party_name"),
		PartyEmail: c.Query("party_email"),
		LeadID:     c.Query("lead_id"),

		BrokerID: c.Query("broker_id"),

		CreatedFrom: createdFrom,
		CreatedTo:   createdTo,

		Search: c.Query("search"),

		CustomerIDs: customerIDs,
	}

	deals, total, err := h.service.Search(c.Request.Context(), tenantID, filter, brokerID)
	if err != nil {
		if isNotImplemented(err) {
			page := int((offset / limit) + 1)
			response.Paginated(c, "Deals retrieved successfully", []*deal.Deal{}, page, int(limit), 0)
			return
		}
		response.InternalServerError(c, err.Error())
		return
	}

	page := int((offset / limit) + 1)
	response.Paginated(c, "Deals retrieved successfully", deals, page, int(limit), total)
}

// GetStats godoc
// @Summary      Get deal stats
// @Description  Get active proposals count and monthly sales value
// @Tags         deals
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Success      200  {object}  response.Response
// @Failure      403  {object}  response.Response
// @Router       /deals/stats [get]
func (h *DealHandler) GetStats(c *gin.Context) {
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	brokerID, _, err := h.scopedBrokerID(c)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}

	proposals, sales, err := h.service.GetStats(c.Request.Context(), tenantID, brokerID)
	if err != nil {
		if isNotImplemented(err) {
			response.Success(c, "Stats retrieved successfully", gin.H{
				"active_proposals": 0,
				"monthly_sales":    0,
			})
			return
		}
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Stats retrieved successfully", gin.H{
		"active_proposals": proposals,
		"monthly_sales":    sales,
	})
}

// GetByID godoc
// @Summary      Get deal by ID
// @Description  Get a deal by its ID
// @Tags         deals
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Deal ID"
// @Success      200  {object}  response.Response{data=deal.Deal}
// @Failure      404  {object}  response.Response
// @Router       /deals/{id} [get]
func (h *DealHandler) GetByID(c *gin.Context) {
	id := c.Param("id")
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	brokerID, _, err := h.scopedBrokerID(c)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}
	d, err := h.service.GetByID(c.Request.Context(), tenantID, id, brokerID)
	if err != nil {
		response.NotFound(c, err.Error())
		return
	}
	// Populate the computed checklist snapshot before serialization so
	// the Esteira Documentation tab can render progress without an
	// extra round-trip. See deal.ChecklistStats.
	d.PopulateChecklistStats()
	response.Success(c, "Deal retrieved successfully", d)
}

// GetByIDInternal is the internal-API variant of GetByID consumed by
// other Toca services (notably toca-financial's FinancialPreviewService).
// It bypasses the broker scope check because internal callers don't
// carry user context — authorization is enforced upstream by the
// internal API key middleware. tenant_id is required as a query string.
func (h *DealHandler) GetByIDInternal(c *gin.Context) {
	id := c.Param("id")
	tenantID := c.Query("tenant_id")
	if tenantID == "" {
		response.ValidationError(c, "tenant_id is required")
		return
	}
	d, err := h.service.GetByID(c.Request.Context(), tenantID, id, "")
	if err != nil {
		response.NotFound(c, err.Error())
		return
	}
	d.PopulateChecklistStats()
	response.Success(c, "Deal retrieved successfully", d)
}

// GetAuditLog godoc
// @Summary      Get audit trail for a deal
// @Description  Return the audit.events entries for this deal, newest first.
// @Tags         deals
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Deal ID"
// @Param        limit query int false "Page size (default 100, max 500)"
// @Success      200  {object}  response.Response{data=[]audit.LogEntry}
// @Failure      403  {object}  response.Response
// @Failure      404  {object}  response.Response
// @Router       /deals/{id}/audit-log [get]
func (h *DealHandler) GetAuditLog(c *gin.Context) {
	id := c.Param("id")
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	brokerID, _, err := h.scopedBrokerID(c)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}
	// Re-use the existing access check: if the requester can't see the deal,
	// they can't see its audit trail either. GetByID returns NotFound on a
	// permission miss, which is what we want — leaks no existence info.
	if _, err := h.service.GetByID(c.Request.Context(), tenantID, id, brokerID); err != nil {
		response.NotFound(c, err.Error())
		return
	}

	limit := 0
	if raw := c.Query("limit"); raw != "" {
		if n, perr := strconv.Atoi(raw); perr == nil {
			limit = n
		}
	}

	entries, err := audit.ListByEntity(c.Request.Context(), tenantID, "Deal", id, limit)
	if err != nil {
		response.InternalServerError(c, "failed to load audit log: "+err.Error())
		return
	}
	response.Success(c, "Audit log retrieved", entries)
}

// UpdateStatus godoc
// @Summary      Update deal status
// @Description  Update the status of a deal
// @Tags         deals
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Deal ID"
// @Param        request body handlers.UpdateStatusRequest true "Update Status Request"
// @Success      200  {object}  response.Response{data=deal.Deal}
// @Failure      400  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /deals/{id}/status [patch]
func (h *DealHandler) UpdateStatus(c *gin.Context) {
	id := c.Param("id")
	var req UpdateStatusRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	brokerID, userID, err := h.scopedBrokerID(c)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}

	// Approval gate (#416): apenas perfis com `deals:approve` movem deals
	// acima do threshold (R$ 500k default). Avalia AGORA, no handler, em
	// vez de no middleware porque a regra depende do valor do deal — não
	// pode ser uma decisão estática por rota.
	//
	// Quando o provider não está wired (dev/test setups antigos), trata
	// como "approval permitido" para não regredir o fluxo legacy. Em
	// produção, routes.go injeta o CorePermissionProvider explicitamente.
	actorCanApprove := true
	if h.permissionProvider != nil {
		actorCanApprove = auth.HasPermission(c, h.permissionProvider, "deals:approve")
	}

	d, err := h.service.UpdateStatusAuthorized(c.Request.Context(), tenantID, id, brokerID, req.Status, userID, req.Notes, actorCanApprove)
	if err != nil {
		switch {
		case errors.Is(err, service.ErrApprovalRequired):
			// 403 Forbidden — caller pode chamar o endpoint mas não tem
			// permission para deals desse valor.
			response.Forbidden(c, err.Error())
			return
		case errors.Is(err, service.ErrProposalNotApproved),
			errors.Is(err, service.ErrPartiesPending),
			errors.Is(err, service.ErrSpouseMissing):
			response.ValidationError(c, err.Error())
			return
		}
		// Legacy string matching mantido enquanto outros gates não foram
		// migrados para errors-typed (ex.: "all required signers..." em
		// StatusConverted transition).
		if err.Error() == "invalid status transition" {
			response.ValidationError(c, err.Error())
			return
		}
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Deal status updated successfully", d)
}

// ReconcileSigners godoc
// @Summary      Force-resync the signer projection for a deal
// @Description  Forces the deal.Signers projection to be re-applied from
// @Description  the contract's signatories. Recovery hatch for the
// @Description  Esteira "Reconciliar" button when the periodic event flow
// @Description  has drifted. Idempotent.
// @Tags         deals
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id  path  string  true  "Deal ID"
// @Success      200  {object}  response.Envelope
// @Failure      400  {object}  response.Envelope
// @Failure      500  {object}  response.Envelope
// @Router       /deals/{id}/reconcile-signers [post]
func (h *DealHandler) ReconcileSigners(c *gin.Context) {
	id := c.Param("id")
	if id == "" {
		response.ValidationError(c, "deal id is required")
		return
	}
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	if err := h.service.ReconcileSigners(c.Request.Context(), tenantID, id); err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	response.Success(c, "Signer projection reconciled", gin.H{"deal_id": id, "tenant_id": tenantID})
}

// Delete godoc
// @Summary      Delete deal
// @Description  Delete a deal by its ID
// @Tags         deals
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Deal ID"
// @Success      200  {object}  response.Response
// @Failure      404  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /deals/{id} [delete]
func (h *DealHandler) Delete(c *gin.Context) {
	id := c.Param("id")
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	brokerID, _, err := h.scopedBrokerID(c)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}
	if err := h.service.Delete(c.Request.Context(), tenantID, id, brokerID); err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	response.Success(c, "Deal deleted successfully", nil)
}

type AddProposalRequest struct {
	Value         float64 `json:"value" binding:"required"`
	PaymentMethod string  `json:"payment_method" binding:"required"`
	Installments  int     `json:"installments"`
	DownPayment   float64 `json:"down_payment"`
	Notes         string  `json:"notes"`
}

// AddProposal godoc
// @Summary      Add proposal
// @Description  Add a new proposal to a deal
// @Tags         deals
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Deal ID"
// @Param        request body handlers.AddProposalRequest true "Add Proposal Request"
// @Success      200  {object}  response.Response{data=deal.Deal}
// @Failure      400  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /deals/{id}/proposals [post]
func (h *DealHandler) AddProposal(c *gin.Context) {
	id := c.Param("id")
	var req AddProposalRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	brokerID, userID, err := h.scopedBrokerID(c)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}

	d, err := h.service.AddProposal(c.Request.Context(), tenantID, id, brokerID, req.Value, req.PaymentMethod, req.Installments, req.DownPayment, userID, req.Notes)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Proposal added successfully", d)
}

type UpdateDueDiligenceRequest struct {
	ScoreSerasa  *int   `json:"score_serasa"`
	CNDStatus    string `json:"cnd_status"`
	LegalOpinion string `json:"legal_opinion"`
	Status       string `json:"status"`
}

// UpdateDueDiligence godoc
// @Summary      Update due diligence
// @Description  Update due diligence information
// @Tags         deals
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Deal ID"
// @Param        request body handlers.UpdateDueDiligenceRequest true "Update Due Diligence Request"
// @Success      200  {object}  response.Response{data=deal.Deal}
// @Failure      400  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /deals/{id}/due-diligence [put]
func (h *DealHandler) UpdateDueDiligence(c *gin.Context) {
	id := c.Param("id")
	var req UpdateDueDiligenceRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	brokerID, userID, err := h.scopedBrokerID(c)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}

	d, err := h.service.UpdateDueDiligence(c.Request.Context(), tenantID, id, brokerID, req.ScoreSerasa, req.CNDStatus, req.LegalOpinion, req.Status, userID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Due diligence updated successfully", d)
}

type AddSignerRequest struct {
	Name       string             `json:"name" binding:"required"`
	Email      string             `json:"email" binding:"required,email"`
	Role       deal.SignatoryRole `json:"role" binding:"required"`
	IsRequired *bool              `json:"is_required,omitempty"`
}

// AddSigner godoc
// @Summary      Add signer
// @Description  Add a signer to the deal
// @Tags         deals
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Deal ID"
// @Param        request body handlers.AddSignerRequest true "Add Signer Request"
// @Success      200  {object}  response.Response{data=deal.Deal}
// @Failure      400  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /deals/{id}/signers [post]
func (h *DealHandler) AddSigner(c *gin.Context) {
	id := c.Param("id")
	var req AddSignerRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	brokerID, userID, err := h.scopedBrokerID(c)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}

	d, err := h.service.AddSigner(c.Request.Context(), tenantID, id, brokerID, req.Name, req.Email, req.Role, req.IsRequired, userID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Signer added successfully", d)
}

type UpdateSignerRequest struct {
	IsRequired *bool               `json:"is_required,omitempty"`
	Name       *string             `json:"name,omitempty"`
	Email      *string             `json:"email,omitempty"`
	Role       *deal.SignatoryRole `json:"role,omitempty"`
}

// UpdateSigner updates editable signer fields (configuration). Distinct from
// UpdateSignerStatus which is reserved for the signature flow.
// @Router       /deals/{id}/signers/{signerId} [put]
func (h *DealHandler) UpdateSigner(c *gin.Context) {
	id := c.Param("id")
	signerID := c.Param("signerId")
	var req UpdateSignerRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	brokerID, userID, err := h.scopedBrokerID(c)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}

	d, err := h.service.UpdateSigner(c.Request.Context(), tenantID, id, brokerID, signerID, service.SignerUpdate{
		IsRequired: req.IsRequired,
		Name:       req.Name,
		Email:      req.Email,
		Role:       req.Role,
	}, userID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Signer updated successfully", d)
}

type UpdateSignerStatusRequest struct {
	Status       deal.SignerStatus `json:"status" binding:"required"`
	SignatureURL string            `json:"signature_url"`
}

// UpdateSignerStatus godoc
// @Summary      Update signer status
// @Description  Update the status of a signer
// @Tags         deals
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Deal ID"
// @Param        signerId path string true "Signer ID"
// @Param        request body handlers.UpdateSignerStatusRequest true "Update Signer Status Request"
// @Success      200  {object}  response.Response{data=deal.Deal}
// @Failure      400  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /deals/{id}/signers/{signerId} [patch]
func (h *DealHandler) UpdateSignerStatus(c *gin.Context) {
	id := c.Param("id")
	signerID := c.Param("signerId")
	var req UpdateSignerStatusRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	brokerID, userID, err := h.scopedBrokerID(c)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}

	d, err := h.service.UpdateSignerStatus(c.Request.Context(), tenantID, id, brokerID, signerID, req.Status, req.SignatureURL, userID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Signer status updated successfully", d)
}

// RemoveSigner godoc
// @Summary      Remove signer
// @Description  Remove a signer from the deal
// @Tags         deals
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Deal ID"
// @Param        signerId path string true "Signer ID"
// @Success      200  {object}  response.Response{data=deal.Deal}
// @Failure      400  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /deals/{id}/signers/{signerId} [delete]
func (h *DealHandler) RemoveSigner(c *gin.Context) {
	id := c.Param("id")
	signerID := c.Param("signerId")

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	brokerID, userID, err := h.scopedBrokerID(c)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}

	d, err := h.service.RemoveSigner(c.Request.Context(), tenantID, id, brokerID, signerID, userID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Signer removed successfully", d)
}

// InviteSigner godoc
// @Summary      Invite signer
// @Description  Send an invitation to a deal signer
// @Tags         deals
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Deal ID"
// @Param        signerId path string true "Signer ID"
// @Success      200  {object}  response.Response
// @Failure      400  {object}  response.Response
// @Failure      404  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /deals/{id}/signers/{signerId}/invite [post]
func (h *DealHandler) InviteSigner(c *gin.Context) {
	id := c.Param("id")
	signerID := c.Param("signerId")

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	brokerID, _, err := h.scopedBrokerID(c)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}

	if err := h.service.InviteSigner(c.Request.Context(), tenantID, id, brokerID, signerID); err != nil {
		if err.Error() == "deal not found" || err.Error() == "signer not found" {
			response.NotFound(c, err.Error())
		} else if err.Error() == "signer must have an email to be invited" {
			response.Error(c, 400, err.Error())
		} else {
			response.InternalServerError(c, err.Error())
		}
		return
	}

	response.Success(c, "Signer invited successfully", nil)
}

type UpdatePartyRequest struct {
	Role              *deal.PartyRole           `json:"role,omitempty"`
	NoSpouseDeclared  *bool                     `json:"no_spouse_declared,omitempty"`
	Representation    *deal.PartyRepresentation `json:"representation,omitempty"`
	SignatureRequired *bool                     `json:"signature_required,omitempty"`
	// Campos identificadores — editáveis pelo painel de partes da Esteira
	// para o operador completar o cadastro de uma parte. O documento
	// (CPF/CNPJ) em particular é exigido pelo gate de transição para
	// CONTRACT e não tinha caminho de edição antes.
	Name     *string `json:"name,omitempty"`
	Email    *string `json:"email,omitempty"`
	Phone    *string `json:"phone,omitempty"`
	Document *string `json:"document,omitempty"`
}

func (h *DealHandler) ListDealParties(c *gin.Context) {
	id := c.Param("id")
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	brokerID, _, err := h.scopedBrokerID(c)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}
	parties, err := h.service.ListDealParties(c.Request.Context(), tenantID, id, brokerID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	response.Success(c, "Deal parties retrieved successfully", parties)
}

func (h *DealHandler) AddParty(c *gin.Context) {
	id := c.Param("id")
	var req CreatePartyRequest
	if !validation.BindJSON(c, &req) {
		return
	}
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	brokerID, userID, err := h.scopedBrokerID(c)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}
	d, err := h.service.AddParty(c.Request.Context(), tenantID, id, brokerID, deal.Party{
		LeadID:           req.LeadID,
		AccountID:        req.AccountID,
		Name:             req.Name,
		Email:            req.Email,
		Phone:            req.Phone,
		Document:         req.Document,
		Kind:             req.Kind,
		Role:             req.Role,
		SpouseOfPartyID:  req.SpouseOfPartyID,
		NoSpouseDeclared: req.NoSpouseDeclared,
		Representation:   req.Representation,
		SharePct:         req.SharePct,
		IsPrimary:        req.IsPrimary,
	}, userID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	response.Success(c, "Party added successfully", d)
}

func (h *DealHandler) RemoveParty(c *gin.Context) {
	id := c.Param("id")
	partyID := c.Param("partyId")
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	brokerID, userID, err := h.scopedBrokerID(c)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}
	d, err := h.service.RemoveParty(c.Request.Context(), tenantID, id, brokerID, partyID, userID)
	if err != nil {
		if strings.HasPrefix(err.Error(), "cannot remove the only primary party for role") {
			role := ""
			parts := strings.Split(err.Error(), "'")
			if len(parts) >= 2 {
				role = parts[1]
			}
			roleLabel := role
			switch role {
			case string(deal.PartyRoleTenant):
				roleLabel = "inquilino"
			case string(deal.PartyRoleBuyer):
				roleLabel = "comprador"
			case string(deal.PartyRoleOwner):
				roleLabel = "proprietário"
			case string(deal.PartyRoleGuarantor):
				roleLabel = "fiador/avalista"
			case string(deal.PartyRoleWitness):
				roleLabel = "testemunha"
			}
			response.ValidationError(c, fmt.Sprintf("Não é possível remover a única parte primária do papel %s. Defina outra parte como primária antes de remover.", roleLabel))
			return
		}
		response.InternalServerError(c, err.Error())
		return
	}
	response.Success(c, "Party removed successfully", d)
}

func (h *DealHandler) UpdatePartyRole(c *gin.Context) {
	id := c.Param("id")
	partyID := c.Param("partyId")
	var req UpdatePartyRequest
	if !validation.BindJSON(c, &req) {
		return
	}
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	brokerID, userID, err := h.scopedBrokerID(c)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}
	d, err := h.service.UpdateParty(c.Request.Context(), tenantID, id, brokerID, partyID, req.Role, req.NoSpouseDeclared, req.Representation, req.SignatureRequired, &service.PartyIdentityPatch{
		Name:     req.Name,
		Email:    req.Email,
		Phone:    req.Phone,
		Document: req.Document,
	}, userID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	response.Success(c, "Party updated successfully", d)
}

func (h *DealHandler) UpdatePartyDueDiligence(c *gin.Context) {
	id := c.Param("id")
	partyID := c.Param("partyId")
	var req UpdateDueDiligenceRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	brokerID, userID, err := h.scopedBrokerID(c)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}

	d, err := h.service.UpdatePartyDueDiligence(c.Request.Context(), tenantID, id, brokerID, partyID, req.ScoreSerasa, req.CNDStatus, req.LegalOpinion, req.Status, userID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	response.Success(c, "Party due diligence updated successfully", d)
}

// ApplyExtractionField é um campo identificado pela IA que o operador aceita
// (possivelmente corrigido) para gravar na party.
type ApplyExtractionField struct {
	Name       string  `json:"name"`
	Target     string  `json:"target,omitempty"`
	Value      string  `json:"value"`
	Confidence float64 `json:"confidence,omitempty"`
}

// ApplyExtractionRequest é o corpo de POST /deals/:id/parties/:partyId/apply-extraction.
type ApplyExtractionRequest struct {
	DocumentID string                 `json:"document_id,omitempty"`
	Fields     []ApplyExtractionField `json:"fields"`
}

// ApplyExtraction grava na party os campos identificados pela IA que o operador
// validou/corrigiu, marcando a origem como "validated". É o caminho de correção
// de divergências e validação manual.
func (h *DealHandler) ApplyExtraction(c *gin.Context) {
	id := c.Param("id")
	partyID := c.Param("partyId")
	var req ApplyExtractionRequest
	if !validation.BindJSON(c, &req) {
		return
	}
	if len(req.Fields) == 0 {
		response.ValidationError(c, "fields é obrigatório")
		return
	}
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	brokerID, userID, err := h.scopedBrokerID(c)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}
	fields := make([]service.ExtractedFieldApply, 0, len(req.Fields))
	for _, f := range req.Fields {
		fields = append(fields, service.ExtractedFieldApply{
			Name:       f.Name,
			Target:     f.Target,
			Value:      f.Value,
			Confidence: f.Confidence,
		})
	}
	d, err := h.service.ApplyExtractedFields(c.Request.Context(), tenantID, id, brokerID, partyID, fields, deal.ProvenanceValidated, req.DocumentID, userID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	response.Success(c, "Dados validados e aplicados à parte", d)
}

func (h *DealHandler) SetPrimaryParty(c *gin.Context) {
	id := c.Param("id")
	partyID := c.Param("partyId")
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	brokerID, userID, err := h.scopedBrokerID(c)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}
	d, err := h.service.SetPrimaryParty(c.Request.Context(), tenantID, id, brokerID, partyID, userID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	response.Success(c, "Primary party updated successfully", d)
}

// ── Checklist handlers ──

type InitChecklistRequest struct {
	Items []deal.ChecklistItem `json:"items" binding:"required"`
}

type AddChecklistItemRequest struct {
	Name        string                     `json:"name" binding:"required"`
	Category    deal.ChecklistItemCategory `json:"category" binding:"required"`
	PartyID     string                     `json:"party_id,omitempty"`
	Required    bool                       `json:"required"`
	Description string                     `json:"description"`
}

type UpdateChecklistItemStatusRequest struct {
	Status          deal.ChecklistItemStatus `json:"status" binding:"required"`
	RejectionReason string                   `json:"rejection_reason"`
}

// InitChecklist godoc
// @Summary      Initialize checklist
// @Description  Replace the entire checklist (apply a template)
// @Tags         deals
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Deal ID"
// @Param        request body handlers.InitChecklistRequest true "Init Checklist Request"
// @Success      200  {object}  response.Response{data=deal.Deal}
// @Failure      400  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /deals/{id}/checklist [put]
func (h *DealHandler) InitChecklist(c *gin.Context) {
	id := c.Param("id")
	var req InitChecklistRequest
	if !validation.BindJSON(c, &req) {
		return
	}
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	brokerID, userID, err := h.scopedBrokerID(c)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}
	d, err := h.service.InitDealChecklist(c.Request.Context(), tenantID, id, brokerID, req.Items, userID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	response.Success(c, "Checklist initialized successfully", d)
}

// AddChecklistItem godoc
// @Summary      Add checklist item
// @Description  Add a single item to the deal checklist
// @Tags         deals
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Deal ID"
// @Param        request body handlers.AddChecklistItemRequest true "Add Checklist Item Request"
// @Success      200  {object}  response.Response{data=deal.Deal}
// @Failure      400  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /deals/{id}/checklist [post]
func (h *DealHandler) AddChecklistItem(c *gin.Context) {
	id := c.Param("id")
	var req AddChecklistItemRequest
	if !validation.BindJSON(c, &req) {
		return
	}
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	brokerID, userID, err := h.scopedBrokerID(c)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}
	d, err := h.service.AddChecklistItem(c.Request.Context(), tenantID, id, brokerID, req.Name, req.Category, req.Required, req.Description, req.PartyID, userID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	response.Success(c, "Checklist item added successfully", d)
}

// RemoveChecklistItem godoc
// @Summary      Remove checklist item
// @Description  Remove an item from the deal checklist
// @Tags         deals
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Deal ID"
// @Param        itemId path string true "Checklist Item ID"
// @Success      200  {object}  response.Response{data=deal.Deal}
// @Failure      500  {object}  response.Response
// @Router       /deals/{id}/checklist/{itemId} [delete]
func (h *DealHandler) RemoveChecklistItem(c *gin.Context) {
	id := c.Param("id")
	itemID := c.Param("itemId")
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	brokerID, userID, err := h.scopedBrokerID(c)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}
	d, err := h.service.RemoveChecklistItem(c.Request.Context(), tenantID, id, brokerID, itemID, userID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	response.Success(c, "Checklist item removed successfully", d)
}

// UpdateChecklistItemStatus godoc
// @Summary      Update checklist item status
// @Description  Update the status of a checklist item (approve, reject, upload)
// @Tags         deals
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Deal ID"
// @Param        itemId path string true "Checklist Item ID"
// @Param        request body handlers.UpdateChecklistItemStatusRequest true "Update Status Request"
// @Success      200  {object}  response.Response{data=deal.Deal}
// @Failure      400  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /deals/{id}/checklist/{itemId} [patch]
func (h *DealHandler) UpdateChecklistItemStatus(c *gin.Context) {
	id := c.Param("id")
	itemID := c.Param("itemId")
	var req UpdateChecklistItemStatusRequest
	if !validation.BindJSON(c, &req) {
		return
	}
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	brokerID, userID, err := h.scopedBrokerID(c)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}
	d, err := h.service.UpdateChecklistItemStatus(c.Request.Context(), tenantID, id, brokerID, itemID, req.Status, req.RejectionReason, userID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	response.Success(c, "Checklist item status updated successfully", d)
}

// SolicitChecklistItem godoc
// @Summary      Solicit checklist item
// @Description  Mark a checklist item as solicited (requested from client)
// @Tags         deals
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Deal ID"
// @Param        itemId path string true "Checklist Item ID"
// @Success      200  {object}  response.Response{data=deal.Deal}
// @Failure      500  {object}  response.Response
// @Router       /deals/{id}/checklist/{itemId}/solicit [post]
func (h *DealHandler) SolicitChecklistItem(c *gin.Context) {
	id := c.Param("id")
	itemID := c.Param("itemId")
	var req struct {
		PartyID         string                         `json:"party_id,omitempty"`
		RequestedFields []deal.ChecklistRequestedField `json:"requested_fields,omitempty"`
	}
	if !validation.BindJSONOptional(c, &req) {
		return
	}
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	brokerID, userID, err := h.scopedBrokerID(c)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}
	d, err := h.service.SolicitChecklistItem(c.Request.Context(), tenantID, id, brokerID, itemID, req.PartyID, req.RequestedFields, userID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	response.Success(c, "Checklist item solicited successfully", d)
}

// ── Portal (public) handlers ──

func checkPortalAccess(c *gin.Context, d *deal.Deal) bool {
	emailVal, exists := c.Get("email")
	if !exists {
		return false
	}
	email := emailVal.(string)

	for _, s := range d.Signers {
		if s.Email == email {
			return true
		}
	}
	// Optionally check Customer email if we had it, but Signers usually include the customer.
	return false
}

// GetPortalDeal godoc
// @Summary      Get portal deal
// @Description  Get deal info for a deal via portal token (authenticated via OTP)
// @Tags         portal
// @Produce      json
// @Security     BearerAuth
// @Param        token path string true "Portal Token (base64 encoded deal ID)"
// @Success      200  {object}  response.Response{data=deal.Deal}
// @Failure      400  {object}  response.Response
// @Failure      404  {object}  response.Response
// @Router       /portal/{token} [get]
func (h *DealHandler) GetPortalDeal(c *gin.Context) {
	token := c.Param("token")
	tenantID, dealID, err := decodePortalToken(token)
	if err != nil {
		response.ValidationError(c, "invalid portal token")
		return
	}
	d, err := h.service.GetByID(c.Request.Context(), tenantID, dealID, "")
	if err != nil {
		response.NotFound(c, "deal not found")
		return
	}

	if !checkPortalAccess(c, d) {
		response.Forbidden(c, "you don't have access to this deal")
		return
	}

	response.Success(c, "Deal retrieved successfully", d)
}

// GetPortalChecklist godoc
// @Summary      Get portal checklist
// @Description  Get checklist items for a deal via portal token (authenticated via OTP)
// @Tags         portal
// @Produce      json
// @Security     BearerAuth
// @Param        token path string true "Portal Token (base64 encoded deal ID)"
// @Success      200  {object}  response.Response{data=[]deal.ChecklistItem}
// @Failure      400  {object}  response.Response
// @Failure      404  {object}  response.Response
// @Router       /portal/{token}/checklist [get]
func (h *DealHandler) GetPortalChecklist(c *gin.Context) {
	token := c.Param("token")
	tenantID, dealID, err := decodePortalToken(token)
	if err != nil {
		response.ValidationError(c, "invalid portal token")
		return
	}
	d, err := h.service.GetByID(c.Request.Context(), tenantID, dealID, "")
	if err != nil {
		response.NotFound(c, "deal not found")
		return
	}

	if !checkPortalAccess(c, d) {
		response.Forbidden(c, "you don't have access to this deal")
		return
	}

	response.Success(c, "Checklist retrieved successfully", d.Checklist)
}

// PortalUploadChecklistItem godoc
// @Summary      Portal upload checklist item
// @Description  Mark a checklist item as uploaded via client portal (authenticated via OTP)
// @Tags         portal
// @Produce      json
// @Security     BearerAuth
// @Param        token path string true "Portal Token (base64 encoded deal ID)"
// @Param        itemId path string true "Checklist Item ID"
// @Success      200  {object}  response.Response{data=deal.Deal}
// @Failure      400  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /portal/{token}/checklist/{itemId}/upload [patch]
func (h *DealHandler) PortalUploadChecklistItem(c *gin.Context) {
	token := c.Param("token")
	itemID := c.Param("itemId")
	tenantID, dealID, err := decodePortalToken(token)
	if err != nil {
		response.ValidationError(c, "invalid portal token")
		return
	}

	d, err := h.service.GetByID(c.Request.Context(), tenantID, dealID, "")
	if err != nil {
		response.NotFound(c, "deal not found")
		return
	}

	if !checkPortalAccess(c, d) {
		response.Forbidden(c, "you don't have access to this deal")
		return
	}

	d, err = h.service.PortalUploadChecklistItem(c.Request.Context(), tenantID, dealID, itemID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	response.Success(c, "Document uploaded successfully", d)
}

// decodePortalToken decodes a base64 portal token in "tenantID:dealID" format.
func decodePortalToken(token string) (tenantID, dealID string, err error) {
	decoded, err := base64.StdEncoding.DecodeString(token)
	if err != nil {
		return "", "", err
	}
	parts := strings.SplitN(string(decoded), ":", 2)
	if len(parts) != 2 || parts[0] == "" || parts[1] == "" {
		return "", "", errors.New("invalid portal token format")
	}
	return parts[0], parts[1], nil
}

type AddBrokerParticipationRequest struct {
	BrokerID   string                       `json:"broker_id" binding:"required"`
	Role       deal.BrokerParticipationRole `json:"role" binding:"required,oneof=captador visitador fechamento"`
	Commission float64                      `json:"commission,omitempty"`
	Percentage float64                      `json:"percentage,omitempty"`
}

// AddBrokerParticipation godoc
// @Summary      Add broker participation to deal
// @Description  Add a broker with a specific role (captador, visitador, fechamento) to a deal for history and commission purposes
// @Tags         deals
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Deal ID"
// @Param        request body handlers.AddBrokerParticipationRequest true "Add Broker Participation Request"
// @Success      200  {object}  response.Response{data=deal.Deal}
// @Failure      400  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /deals/{id}/broker-participations [post]
func (h *DealHandler) AddBrokerParticipation(c *gin.Context) {
	id := c.Param("id")
	var req AddBrokerParticipationRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	scopeBrokerID, _, err := h.scopedBrokerID(c)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}

	d, err := h.service.AddBrokerParticipation(c.Request.Context(), tenantID, id, scopeBrokerID, req.BrokerID, req.Role, req.Commission, req.Percentage)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Broker participation added successfully", d)
}

// SetBrokerParticipationsRequest carries the full replacement payload for
// PUT /deals/:id/broker-participations. Used by admin/gestor UI to adjust
// the commission distribution (captador / visitador / fechamento) — issue
// #420. Sum of percentages must be 100% (±0.01); validated server-side.
type SetBrokerParticipationsRequest struct {
	Participations []SetBrokerParticipationItem `json:"participations" binding:"required,min=1,dive"`
}

type SetBrokerParticipationItem struct {
	BrokerID   string                       `json:"broker_id" binding:"required"`
	Role       deal.BrokerParticipationRole `json:"role" binding:"required,oneof=captador visitador fechamento"`
	Commission float64                      `json:"commission,omitempty"`
	Percentage float64                      `json:"percentage" binding:"min=0,max=100"`
}

// SetBrokerParticipations godoc
// @Summary      Replace all broker participations on a deal
// @Description  Replace the entire broker_participations array. Sum of percentages must be 100% (±0.01). Locked once the deal reaches CONVERTED (contract signed). Issue #420.
// @Tags         deals
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Deal ID"
// @Param        request body handlers.SetBrokerParticipationsRequest true "Broker Participations payload"
// @Success      200  {object}  response.Response{data=deal.Deal}
// @Failure      400  {object}  response.Response
// @Failure      403  {object}  response.Response
// @Failure      409  {object}  response.Response "Deal is locked (CONVERTED/CANCELLED)"
// @Failure      422  {object}  response.Response "Sum is not 100"
// @Failure      500  {object}  response.Response
// @Router       /deals/{id}/broker-participations [put]
func (h *DealHandler) SetBrokerParticipations(c *gin.Context) {
	id := c.Param("id")
	var req SetBrokerParticipationsRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	scopeBrokerID, _, err := h.scopedBrokerID(c)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}

	// Actor identification for audit. Both ID and name are best-effort —
	// scopedBrokerID lookup already authorises the call; here we just
	// enrich the audit trail. We pass the name (not email) because that's
	// what `pkg/context` exposes today; audit consumers (admin UI) prefer
	// the human-readable label anyway.
	actorID, _ := context.GetAccountID(c.Request.Context())
	actorEmail, _ := context.GetUserName(c.Request.Context())

	// Translate the request DTO into the domain type once so the service
	// signature stays tight. defensive copy: the user can't mutate the
	// slice we hold via shared pointer.
	domainBPs := make([]deal.BrokerParticipation, 0, len(req.Participations))
	for _, item := range req.Participations {
		domainBPs = append(domainBPs, deal.BrokerParticipation{
			BrokerID:   item.BrokerID,
			Role:       item.Role,
			Commission: item.Commission,
			Percentage: item.Percentage,
		})
	}

	d, err := h.service.SetBrokerParticipations(c.Request.Context(), tenantID, id, scopeBrokerID, actorID, actorEmail, domainBPs)
	if err != nil {
		switch {
		case errors.Is(err, service.ErrInvalidSplitSum):
			// 422 Unprocessable — caller's payload was syntactically valid
			// but business-invalid (sum ≠ 100, percentage out of range).
			response.UnprocessableEntity(c, err.Error())
			return
		case errors.Is(err, service.ErrSplitLockedAfterSigned):
			// 409 Conflict — request collides with the deal lifecycle.
			// Frontend already shows the lock badge but it's race-safe
			// to enforce server-side: two admins on two tabs could try
			// to edit while a contract just landed in SIGNED.
			response.Conflict(c, err.Error())
			return
		default:
			response.InternalServerError(c, err.Error())
			return
		}
	}

	response.Success(c, "Broker participations updated successfully", d)
}

// ── Client Portal Handlers ──

// GetMyLeads godoc
// @Summary      Get client's leads
// @Description  Get all leads/interests where the user is the client
// @Tags         client-portal
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Success      200  {object}  response.Response
// @Failure      401  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /client-portal/leads [get]
func (h *DealHandler) GetMyLeads(c *gin.Context) {
	accountID, err := context.GetAccountID(c.Request.Context())
	if err != nil || accountID == "" {
		response.Forbidden(c, "user context required")
		return
	}

	leads, err := h.service.GetMyLeads(c.Request.Context(), accountID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Client leads retrieved successfully", leads)
}

// GetMyDeals godoc
// @Summary      Get my deals
// @Description  List deals where the current user is a signer
// @Tags         portal
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Success      200  {object}  response.Response{data=[]deal.Deal}
// @Failure      401  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /client-portal/deals [get]
func (h *DealHandler) GetMyDeals(c *gin.Context) {
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	deals, err := h.service.ListBySignerIdentity(c.Request.Context(), accountID, email)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	out := make([]ClientPortalDealDTO, 0, len(deals))
	for _, d := range deals {
		my := findMyParty(d, accountID, email)
		myID := ""
		myRole := deal.PartyRole("")
		if my != nil {
			myID = my.ID
			myRole = my.Role
		}
		out = append(out, ClientPortalDealDTO{
			Deal:      dealForPortal(d, my),
			MyPartyID: myID,
			MyRole:    myRole,
		})
	}

	response.Success(c, "Deals retrieved successfully", out)
}

func (h *DealHandler) ListMyChannels(c *gin.Context) {
	accountID, _ := context.GetAccountID(c.Request.Context())

	if accountID == "" {
		response.Unauthorized(c, "account authentication required")
		return
	}

	channels, err := h.service.ListMyChannels(c.Request.Context(), accountID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Channels retrieved successfully", channels)
}

func (h *DealHandler) GetMyDealChannel(c *gin.Context) {
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	dealID := c.Param("id")

	if accountID == "" && email == "" {
		response.Unauthorized(c, "authentication required")
		return
	}

	channel, err := h.service.GetMyDealChannel(c.Request.Context(), accountID, email, dealID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Channel retrieved successfully", channel)
}

// GetMyDeal godoc
// @Summary      Get my deal
// @Description  Get a deal by ID where the current user is a signer
// @Tags         portal
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Deal ID"
// @Success      200  {object}  response.Response{data=deal.Deal}
// @Failure      401  {object}  response.Response
// @Failure      403  {object}  response.Response
// @Failure      404  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /client-portal/deals/{id} [get]
func (h *DealHandler) GetMyDeal(c *gin.Context) {
	id := c.Param("id")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	deals, err := h.service.ListBySignerIdentity(c.Request.Context(), accountID, email)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	var foundDeal *deal.Deal
	for _, d := range deals {
		if d.ID == id {
			foundDeal = d
			break
		}
	}

	if foundDeal == nil {
		response.Forbidden(c, "deal not found or access denied")
		return
	}

	my := findMyParty(foundDeal, accountID, email)
	myID := ""
	myRole := deal.PartyRole("")
	if my != nil {
		myID = my.ID
		myRole = my.Role
	}

	response.Success(c, "Deal retrieved successfully", ClientPortalDealDTO{
		Deal:      dealForPortal(foundDeal, my),
		MyPartyID: myID,
		MyRole:    myRole,
	})
}

type RejectProposalRequest struct {
	Reason       string   `json:"reason"`
	CounterValue *float64 `json:"counter_value,omitempty"`
}

type AddFavoriteRequest struct {
	PropertyID string `json:"property_id" binding:"required"`
}

func (h *DealHandler) GetMyDealFavorites(c *gin.Context) {
	id := c.Param("id")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	ids, err := h.service.ListMyDealFavorites(c.Request.Context(), accountID, email, id)
	if err != nil {
		if err.Error() == "deal not found or access denied" {
			response.Forbidden(c, "access denied")
			return
		}
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Favorites retrieved successfully", ids)
}

func (h *DealHandler) AddMyDealFavorite(c *gin.Context) {
	id := c.Param("id")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	var req AddFavoriteRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	d, err := h.service.AddMyDealFavorite(c.Request.Context(), accountID, email, id, req.PropertyID)
	if err != nil {
		if err.Error() == "deal not found or access denied" {
			response.Forbidden(c, "access denied")
			return
		}
		if err.Error() == "property_id is required" {
			response.ValidationError(c, err.Error())
			return
		}
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Favorite added successfully", d)
}

func (h *DealHandler) RemoveMyDealFavorite(c *gin.Context) {
	id := c.Param("id")
	propertyID := c.Param("propertyId")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	d, err := h.service.RemoveMyDealFavorite(c.Request.Context(), accountID, email, id, propertyID)
	if err != nil {
		if err.Error() == "deal not found or access denied" {
			response.Forbidden(c, "access denied")
			return
		}
		if err.Error() == "property_id is required" {
			response.ValidationError(c, err.Error())
			return
		}
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Favorite removed successfully", d)
}

func (h *DealHandler) AcceptMyDealProposal(c *gin.Context) {
	id := c.Param("id")
	proposalID := c.Param("proposalId")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())

	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	d, err := h.service.AcceptMyDealProposal(c.Request.Context(), accountID, email, id, proposalID)
	if err != nil {
		if err.Error() == "party not found" || err.Error() == "only primary parties can accept proposals" || err.Error() == "party role cannot accept proposals" {
			response.Forbidden(c, err.Error())
			return
		}
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Proposal accepted successfully", d)
}

func (h *DealHandler) RejectMyDealProposal(c *gin.Context) {
	id := c.Param("id")
	proposalID := c.Param("proposalId")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())

	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	var req RejectProposalRequest
	if !validation.BindJSONOptional(c, &req) {
		return
	}

	d, err := h.service.RejectMyDealProposal(c.Request.Context(), accountID, email, id, proposalID, req.Reason, req.CounterValue)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Proposal rejected successfully", d)
}

func (h *DealHandler) GetMyDealProperty(c *gin.Context) {
	id := c.Param("id")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	p, err := h.service.GetMyDealProperty(c.Request.Context(), accountID, email, id)
	if err != nil {
		response.Forbidden(c, err.Error())
		return
	}
	response.Success(c, "Property retrieved successfully", p)
}

// ClientPortalSignatureDTO is the per-deal view of the signature pipeline
// shown to the portal client. Other signers are PII-filtered (name + role
// + status only) — email/phone/document never leak through this endpoint.
type ClientPortalSignerDTO struct {
	SignerID string `json:"signer_id"`
	Name     string `json:"name"`
	Role     string `json:"role"`
	Status   string `json:"status"`
	SignedAt string `json:"signed_at,omitempty"`
	// RequestSignatureKey is the per-signer Clicksign widget token. Only
	// populated for the calling user's record (MySigner) — never leaks
	// for OtherSigners.
	RequestSignatureKey string `json:"request_signature_key,omitempty"`
}

type ClientPortalSignatureDTO struct {
	HasEnvelope    bool                    `json:"has_envelope"`
	ContractID     string                  `json:"contract_id,omitempty"`
	EnvelopeID     string                  `json:"envelope_id,omitempty"`
	EnvelopeStatus string                  `json:"envelope_status,omitempty"`
	Environment    string                  `json:"environment,omitempty"`
	Deadline       string                  `json:"deadline,omitempty"`
	SignedDocURL   string                  `json:"signed_document_url,omitempty"`
	MySigner       *ClientPortalSignerDTO  `json:"my_signer,omitempty"`
	OtherSigners   []ClientPortalSignerDTO `json:"other_signers"`
	SignedCount    int                     `json:"signed_count"`
	TotalCount     int                     `json:"total_count"`
}

// GetMyDealSignature godoc
// @Summary      Signature status for the calling portal user
// @Description  Returns envelope status + the user's own signer record + a
// @Description  PII-filtered list of the other signers (name, role, status).
// @Tags         portal
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Deal ID"
// @Success      200  {object}  response.Response{data=ClientPortalSignatureDTO}
// @Router       /client-portal/deals/{id}/signature [get]
func (h *DealHandler) GetMyDealSignature(c *gin.Context) {
	id := c.Param("id")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}
	if h.contractService == nil {
		response.InternalServerError(c, "signature view not wired")
		return
	}

	// Access check piggybacks on the existing portal pattern: the caller
	// must appear as a signer on the deal. ListBySignerIdentity already
	// filters by accountID/email.
	deals, err := h.service.ListBySignerIdentity(c.Request.Context(), accountID, email)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	var found *deal.Deal
	for _, d := range deals {
		if d.ID == id {
			found = d
			break
		}
	}
	if found == nil {
		response.Forbidden(c, "deal not found or access denied")
		return
	}

	view, err := h.contractService.GetPortalSignatureView(c.Request.Context(), found.TenantID, id, email)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	dto := ClientPortalSignatureDTO{
		HasEnvelope:    view.HasEnvelope,
		ContractID:     view.ContractID,
		EnvelopeID:     view.EnvelopeID,
		EnvelopeStatus: view.EnvelopeStatus,
		Environment:    view.Environment,
		Deadline:       view.Deadline,
		SignedDocURL:   view.SignedDocURL,
		SignedCount:    view.SignedCount,
		TotalCount:     view.TotalCount,
		OtherSigners:   make([]ClientPortalSignerDTO, 0, len(view.OtherSigners)),
	}
	if view.MySigner != nil {
		dto.MySigner = &ClientPortalSignerDTO{
			SignerID:            view.MySigner.SignerID,
			Name:                view.MySigner.Name,
			Role:                view.MySigner.Role,
			Status:              view.MySigner.Status,
			SignedAt:            view.MySigner.SignedAt,
			RequestSignatureKey: view.MySigner.RequestSignatureKey,
		}
	}
	for _, s := range view.OtherSigners {
		dto.OtherSigners = append(dto.OtherSigners, ClientPortalSignerDTO{
			SignerID: s.SignerID,
			Name:     s.Name,
			Role:     s.Role,
			Status:   s.Status,
			SignedAt: s.SignedAt,
		})
	}
	response.Success(c, "Signature view retrieved successfully", dto)
}

func (h *DealHandler) GetMyDealRecommendations(c *gin.Context) {
	id := c.Param("id")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	props, err := h.service.GetMyDealRecommendations(c.Request.Context(), accountID, email, id, 10)
	if err != nil {
		response.Forbidden(c, err.Error())
		return
	}
	response.Success(c, "Recommendations retrieved successfully", props)
}

// GetMyDealChecklist godoc
// @Summary      Get my deal checklist
// @Description  Get the document checklist for a deal where the current user is a signer
// @Tags         portal
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Deal ID"
// @Success      200  {object}  response.Response{data=[]deal.ChecklistItem}
// @Failure      401  {object}  response.Response
// @Failure      403  {object}  response.Response
// @Failure      404  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /client-portal/deals/{id}/checklist [get]
func (h *DealHandler) GetMyDealChecklist(c *gin.Context) {
	id := c.Param("id")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	deals, err := h.service.ListBySignerIdentity(c.Request.Context(), accountID, email)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	var foundDeal *deal.Deal
	for _, d := range deals {
		if d.ID == id {
			foundDeal = d
			break
		}
	}

	if foundDeal == nil {
		response.Forbidden(c, "deal not found or access denied")
		return
	}

	checklist, err := h.service.GetDealChecklist(c.Request.Context(), foundDeal.TenantID, id)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	my := findMyParty(foundDeal, accountID, email)
	myID := ""
	if my != nil {
		myID = my.ID
	}

	filtered := make([]deal.ChecklistItem, 0, len(checklist))
	for _, item := range checklist {
		if item.PartyID == "" || (myID != "" && item.PartyID == myID) {
			filtered = append(filtered, item)
		}
	}

	response.Success(c, "Checklist retrieved successfully", filtered)
}

func (h *DealHandler) GetMyDealAppointments(c *gin.Context) {
	id := c.Param("id")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	appts, err := h.service.GetMyDealAppointments(c.Request.Context(), accountID, email, id)
	if err != nil {
		if err.Error() == "deal not found or access denied" {
			response.Forbidden(c, "access denied")
			return
		}
		response.Success(c, "Appointments temporarily unavailable", []*portal.Appointment{})
		return
	}
	out := make([]*portal.Appointment, 0, len(appts))
	for _, a := range appts {
		if a == nil {
			continue
		}
		out = append(out, &portal.Appointment{
			ID:          a.ID,
			Title:       a.Title,
			Date:        a.Date,
			Time:        a.Time,
			EndTime:     a.EndTime,
			Type:        a.Type,
			Status:      a.Status,
			Description: a.Description,
			Property:    a.Property,
			CreatedAt:   a.CreatedAt,
		})
	}
	response.Success(c, "Appointments retrieved successfully", out)
}

func (h *DealHandler) GetMyDealCharges(c *gin.Context) {
	id := c.Param("id")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	charges, err := h.service.GetMyDealCharges(c.Request.Context(), accountID, email, id)
	if err != nil {
		response.Forbidden(c, err.Error())
		return
	}
	response.Success(c, "Charges retrieved successfully", charges)
}

// DownloadMyChecklistItem godoc
// @Summary      Download checklist item file
// @Description  Get a presigned URL to download a checklist item file and redirect to it
// @Tags         client-portal
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Deal ID"
// @Param        itemId path string true "Checklist Item ID"
// @Success      302  {string}  string "Redirects to presigned URL"
// @Failure      404  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /client-portal/deals/{id}/checklist/{itemId}/download [get]
func (h *DealHandler) DownloadMyChecklistItem(c *gin.Context) {
	id := c.Param("id")
	itemID := c.Param("itemId")

	accountID := c.GetString("account_id")
	email := c.GetString("email")

	// Verify the user has access to this deal and get tenant ID
	deals, err := h.service.ListBySignerIdentity(c.Request.Context(), accountID, email)
	if err != nil {
		response.NotFound(c, "deal not found or you don't have access")
		return
	}

	var foundTenantID string
	for _, d := range deals {
		if d.ID == id {
			foundTenantID = d.TenantID
			break
		}
	}

	if foundTenantID == "" {
		response.NotFound(c, "deal not found")
		return
	}

	url, err := h.service.GetChecklistItemDownloadURL(c.Request.Context(), foundTenantID, id, "", itemID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	// Workaround for local storage: serve the file directly to avoid Nginx/volume issues
	if strings.Contains(url, "/uploads/") {
		parts := strings.Split(url, "/uploads/")
		if len(parts) == 2 {
			localPath := filepath.Join(os.Getenv("STORAGE_DIR"), parts[1])
			if os.Getenv("STORAGE_DIR") == "" {
				localPath = filepath.Join("/uploads", parts[1])
			}
			if _, err := os.Stat(localPath); err == nil {
				c.File(localPath)
				return
			}
		}
	}

	c.Redirect(http.StatusFound, url)
}

// DownloadChecklistItem godoc
// @Summary      Download checklist item file (CRM)
// @Description  Get a presigned URL to download a checklist item file and redirect to it
// @Tags         deals
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Deal ID"
// @Param        itemId path string true "Checklist Item ID"
// @Success      302  {string}  string "Redirects to presigned URL"
// @Failure      404  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /deals/{id}/checklist/{itemId}/download [get]
func (h *DealHandler) DownloadChecklistItem(c *gin.Context) {
	id := c.Param("id")
	itemID := c.Param("itemId")
	tenantID := c.GetString("tenant_id")

	brokerID, _, err := h.scopedBrokerID(c)
	if err != nil {
		response.Unauthorized(c, "unauthorized")
		return
	}

	url, err := h.service.GetChecklistItemDownloadURL(c.Request.Context(), tenantID, id, brokerID, itemID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	// Workaround for local storage: serve the file directly to avoid Nginx/volume issues
	if strings.Contains(url, "/uploads/") {
		parts := strings.Split(url, "/uploads/")
		if len(parts) == 2 {
			localPath := filepath.Join(os.Getenv("STORAGE_DIR"), parts[1])
			if os.Getenv("STORAGE_DIR") == "" {
				localPath = filepath.Join("/uploads", parts[1])
			}
			if _, err := os.Stat(localPath); err == nil {
				c.File(localPath)
				return
			}
		}
	}

	c.Redirect(http.StatusFound, url)
}

// UploadMyChecklistItem godoc
// @Summary      Upload my checklist item
// @Description  Mark a checklist item as uploaded for a deal where the current user is a signer
// @Tags         portal
// @Accept       multipart/form-data
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Deal ID"
// @Param        itemId path string true "Checklist Item ID"
// @Param        file formData file false "File"
// @Success      200  {object}  response.Response{data=deal.Deal}
// @Failure      401  {object}  response.Response
// @Failure      403  {object}  response.Response
// @Failure      404  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /client-portal/deals/{id}/checklist/{itemId}/upload [post]
func (h *DealHandler) UploadMyChecklistItem(c *gin.Context) {
	id := c.Param("id")
	itemID := c.Param("itemId")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	name, _ := context.GetUserName(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	var (
		file   multipart.File
		header *multipart.FileHeader
	)
	if strings.HasPrefix(c.GetHeader("Content-Type"), "multipart/") {
		f, h2, err := c.Request.FormFile("file")
		if err != nil && !errors.Is(err, http.ErrMissingFile) {
			response.ValidationError(c, "invalid file upload")
			return
		}
		file = f
		header = h2
		if file != nil {
			defer file.Close()
		}
	}

	filename := ""
	contentType := ""
	size := int64(0)
	if header != nil {
		filename = header.Filename
		contentType = header.Header.Get("Content-Type")
		size = header.Size
	}

	d, err := h.service.UploadMyChecklistItem(c.Request.Context(), accountID, email, name, id, itemID, filename, contentType, size, file)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Checklist item uploaded", d)
}

type GetMyChecklistItemUploadURLRequest struct {
	FileName    string `json:"file_name" binding:"required"`
	ContentType string `json:"content_type"`
	FileSize    int64  `json:"file_size"`
}

// GetMyChecklistItemUploadURL godoc
// @Summary      Get presigned upload URL for my checklist item
// @Description  Generates a presigned PUT URL so the client can upload directly to S3/MinIO
// @Tags         portal
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Deal ID"
// @Param        itemId path string true "Checklist Item ID"
// @Param        request body handlers.GetMyChecklistItemUploadURLRequest true "Upload URL Request"
// @Success      200  {object}  response.Response{data=service.ChecklistItemUploadURL}
// @Failure      400  {object}  response.Response
// @Failure      401  {object}  response.Response
// @Failure      403  {object}  response.Response
// @Failure      404  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /client-portal/deals/{id}/checklist/{itemId}/upload-url [post]
func (h *DealHandler) GetMyChecklistItemUploadURL(c *gin.Context) {
	id := c.Param("id")
	itemID := c.Param("itemId")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	var req GetMyChecklistItemUploadURLRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	out, err := h.service.GetMyChecklistItemUploadURL(c.Request.Context(), accountID, email, id, itemID, req.FileName, req.ContentType, req.FileSize)
	if err != nil {
		if err.Error() == "deal not found or access denied" {
			response.Forbidden(c, "access denied")
			return
		}
		if err.Error() == "checklist item not found" {
			response.NotFound(c, err.Error())
			return
		}
		if err.Error() == "storage service not configured" || strings.Contains(err.Error(), "presigned PUT not supported") {
			response.Conflict(c, "direct upload unavailable, use multipart upload")
			return
		}
		response.InternalServerError(c, "failed to generate upload URL")
		return
	}

	response.Success(c, "Presigned upload URL generated", out)
}

type CompleteMyChecklistItemUploadRequest struct {
	StorageKey  string `json:"storage_key" binding:"required"`
	FileName    string `json:"file_name" binding:"required"`
	ContentType string `json:"content_type"`
	FileSize    int64  `json:"file_size"`
}

// CompleteMyChecklistItemUpload godoc
// @Summary      Complete checklist item upload
// @Description  Marks a checklist item as uploaded after the client successfully PUT the file to the presigned URL
// @Tags         portal
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Deal ID"
// @Param        itemId path string true "Checklist Item ID"
// @Param        request body handlers.CompleteMyChecklistItemUploadRequest true "Upload Complete Request"
// @Success      200  {object}  response.Response{data=deal.Deal}
// @Failure      400  {object}  response.Response
// @Failure      401  {object}  response.Response
// @Failure      403  {object}  response.Response
// @Failure      404  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /client-portal/deals/{id}/checklist/{itemId}/upload-complete [post]
func (h *DealHandler) CompleteMyChecklistItemUpload(c *gin.Context) {
	id := c.Param("id")
	itemID := c.Param("itemId")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	name, _ := context.GetUserName(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	var req CompleteMyChecklistItemUploadRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	d, err := h.service.CompleteMyChecklistItemUpload(c.Request.Context(), accountID, email, name, id, itemID, req.StorageKey, req.FileName, req.ContentType, req.FileSize)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Checklist item upload completed", d)
}

type GetAttachmentUploadURLRequest struct {
	FileName    string `json:"file_name" binding:"required"`
	ContentType string `json:"content_type"`
	FileSize    int64  `json:"file_size"`
}

type CompleteAttachmentUploadRequest struct {
	StorageKey string `json:"storage_key" binding:"required"`
}

func (h *DealHandler) GetMyDealMaintenanceAttachmentUploadURL(c *gin.Context) {
	id := c.Param("id")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	var req GetAttachmentUploadURLRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	out, err := h.service.GetMyDealMaintenanceAttachmentUploadURL(c.Request.Context(), accountID, email, id, req.FileName, req.ContentType, req.FileSize)
	if err != nil {
		if err.Error() == "deal not found or access denied" {
			response.Forbidden(c, "access denied")
			return
		}
		if err.Error() == "storage service not configured" || strings.Contains(err.Error(), "presigned PUT not supported") {
			response.Conflict(c, "direct upload unavailable")
			return
		}
		response.InternalServerError(c, "failed to generate upload URL")
		return
	}
	response.Success(c, "Presigned upload URL generated", out)
}

func (h *DealHandler) CompleteMyDealMaintenanceAttachmentUpload(c *gin.Context) {
	id := c.Param("id")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	var req CompleteAttachmentUploadRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	out, err := h.service.CompleteMyDealMaintenanceAttachmentUpload(c.Request.Context(), accountID, email, id, req.StorageKey)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	response.Success(c, "Attachment upload completed", out)
}

func (h *DealHandler) GetMyTicketAttachmentUploadURL(c *gin.Context) {
	ticketID := c.Param("id")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	var req GetAttachmentUploadURLRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	out, err := h.service.GetMyTicketAttachmentUploadURL(c.Request.Context(), accountID, email, ticketID, req.FileName, req.ContentType, req.FileSize)
	if err != nil {
		if err.Error() == "ticket not found or access denied" {
			response.Forbidden(c, "access denied")
			return
		}
		if err.Error() == "storage service not configured" || strings.Contains(err.Error(), "presigned PUT not supported") {
			response.Conflict(c, "direct upload unavailable")
			return
		}
		response.InternalServerError(c, "failed to generate upload URL")
		return
	}
	response.Success(c, "Presigned upload URL generated", out)
}

func (h *DealHandler) CompleteMyTicketAttachmentUpload(c *gin.Context) {
	ticketID := c.Param("id")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	var req CompleteAttachmentUploadRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	out, err := h.service.CompleteMyTicketAttachmentUpload(c.Request.Context(), accountID, email, ticketID, req.StorageKey)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	response.Success(c, "Attachment upload completed", out)
}

func (h *DealHandler) SearchMyDealProperties(c *gin.Context) {
	id := c.Param("id")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	limit := int64(20)
	if v := c.Query("limit"); v != "" {
		if n, err := strconv.ParseInt(v, 10, 64); err == nil && n > 0 {
			limit = n
		}
	}
	offset := int64(0)
	if v := c.Query("offset"); v != "" {
		if n, err := strconv.ParseInt(v, 10, 64); err == nil && n >= 0 {
			offset = n
		}
	}

	var minBedrooms *int
	if v := c.Query("min_bedrooms"); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			minBedrooms = &n
		}
	}

	var minPrice *float64
	if v := c.Query("min_price"); v != "" {
		if n, err := strconv.ParseFloat(v, 64); err == nil {
			minPrice = &n
		}
	}

	var maxPrice *float64
	if v := c.Query("max_price"); v != "" {
		if n, err := strconv.ParseFloat(v, 64); err == nil {
			maxPrice = &n
		}
	}

	params := repository.SearchParams{
		Query:       c.Query("q"),
		ListingType: c.Query("listing_type"),
		MinBedrooms: minBedrooms,
		MinPrice:    minPrice,
		MaxPrice:    maxPrice,
		Limit:       limit,
		Offset:      offset,
	}

	props, err := h.service.SearchMyDealProperties(c.Request.Context(), accountID, email, id, params)
	if err != nil {
		response.Forbidden(c, err.Error())
		return
	}
	response.Success(c, "Properties retrieved successfully", props)
}

func (h *DealHandler) GetMyDealMaintenanceTickets(c *gin.Context) {
	id := c.Param("id")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	tickets, err := h.service.GetMyDealMaintenanceTickets(c.Request.Context(), accountID, email, id)
	if err != nil {
		response.Forbidden(c, err.Error())
		return
	}
	response.Success(c, "Maintenance tickets retrieved successfully", tickets)
}

func (h *DealHandler) CreateMyDealMaintenanceTicket(c *gin.Context) {
	id := c.Param("id")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	name, _ := context.GetUserName(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	var req portal.CreateMaintenanceTicketRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	ticket, err := h.service.CreateMyDealMaintenanceTicket(c.Request.Context(), accountID, email, name, id, req)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	response.Success(c, "Maintenance ticket created successfully", ticket)
}

func (h *DealHandler) GetMyDealTickets(c *gin.Context) {
	id := c.Param("id")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	tickets, err := h.service.GetMyDealTickets(c.Request.Context(), accountID, email, id)
	if err != nil {
		response.Forbidden(c, err.Error())
		return
	}
	response.Success(c, "Tickets retrieved successfully", tickets)
}

func (h *DealHandler) CreateMyDealTicket(c *gin.Context) {
	id := c.Param("id")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	name, _ := context.GetUserName(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	var req portal.CreateTicketRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	t, err := h.service.CreateMyDealTicket(c.Request.Context(), accountID, email, name, id, req)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	response.Success(c, "Ticket created successfully", t)
}

func (h *DealHandler) GetMyTicket(c *gin.Context) {
	ticketID := c.Param("id")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	t, err := h.service.GetMyTicket(c.Request.Context(), accountID, email, ticketID)
	if err != nil {
		response.Forbidden(c, err.Error())
		return
	}
	response.Success(c, "Ticket retrieved successfully", t)
}

func (h *DealHandler) AddMyTicketComment(c *gin.Context) {
	ticketID := c.Param("id")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	name, _ := context.GetUserName(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	var req portal.AddTicketCommentRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	comment, err := h.service.AddMyTicketComment(c.Request.Context(), accountID, email, name, ticketID, req)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	response.Success(c, "Comment added successfully", comment)
}

func (h *DealHandler) CreateMyDealAppointment(c *gin.Context) {
	id := c.Param("id")
	accountID, _ := context.GetAccountID(c.Request.Context())
	email, _ := context.GetEmail(c.Request.Context())
	name, _ := context.GetUserName(c.Request.Context())
	if accountID == "" && email == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	var req portal.CreateAppointmentRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	appt, err := h.service.CreateMyDealAppointment(c.Request.Context(), accountID, email, name, id, req)
	if err != nil {
		if err.Error() == "deal not found or access denied" {
			response.Forbidden(c, "access denied")
			return
		}
		if err.Error() == "date, time and end_time are required" {
			response.ValidationError(c, err.Error())
			return
		}
		if strings.Contains(err.Error(), "calendar service returned status: 409") {
			response.Error(c, http.StatusConflict, "horário indisponível")
			return
		}
		if strings.Contains(err.Error(), "INTERNAL_API_KEY") ||
			strings.Contains(err.Error(), "CALENDAR_SERVICE_URL") ||
			strings.Contains(err.Error(), "calendar service returned status") {
			response.Error(c, http.StatusBadGateway, "calendar integration unavailable")
			return
		}
		response.InternalServerError(c, "failed to create appointment")
		return
	}
	response.Success(c, "Appointment created successfully", appt)
}

// ListChecklistTemplates godoc
// @Summary      List checklist templates available for deals
// @Description  Returns the built-in templates bundled with the platform.
//
//	Per-tenant custom templates ride on top once persistent
//	storage lands (roadmap §4/W4 follow-up). The FE consumes
//	this endpoint with a hardcoded fallback so the experience
//	degrades gracefully if the BE is unreachable.
//
// @Tags         checklist
// @Produce      json
// @Security     BearerAuth
// @Success      200  {object}  response.Response{data=[]deal.ChecklistTemplate}
// @Router       /checklist-templates [get]
func (h *DealHandler) ListChecklistTemplates(c *gin.Context) {
	response.Success(c, "Checklist templates retrieved", deal.BuiltinChecklistTemplates())
}

// AcceptCounterOfferRequest é o body do endpoint admin para aceitar
// contrapropostas (#424). proposal_id é obrigatório porque um deal pode
// ter várias propostas ao longo do tempo — não dá pra inferir "a última"
// sem risco de aceitar a errada.
type AcceptCounterOfferRequest struct {
	ProposalID string `json:"proposal_id" binding:"required"`
}

// AcceptCounterOffer godoc
//
// @Summary      Accept counter-offer (admin)
// @Description  Endpoint admin/operador para aceitar uma contraproposta enviada pelo cliente. Deal.Value é atualizado para o CounterValue da proposal, status vira ACCEPTED, evento publicado.
// @Tags         deals
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Deal ID"
// @Param        request body handlers.AcceptCounterOfferRequest true "Counter-offer acceptance"
// @Success      200  {object}  response.Response{data=deal.Deal}
// @Failure      400  {object}  response.Response  "proposal_id required"
// @Failure      403  {object}  response.Response  "tenant context required"
// @Failure      404  {object}  response.Response  "deal or proposal not found"
// @Failure      409  {object}  response.Response  "proposal is not in COUNTER_OFFER status"
// @Failure      500  {object}  response.Response
// @Router       /deals/{id}/accept-counter-offer [post]
func (h *DealHandler) AcceptCounterOffer(c *gin.Context) {
	id := c.Param("id")
	var req AcceptCounterOfferRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	// Actor (admin/gestor) — capturamos do JWT para audit. UserName é
	// best-effort (vem do JWT name claim quando presente) e serve como
	// rótulo human-readable no audit; o accountID é a chave forense
	// canônica.
	actorID, _ := context.GetAccountID(c.Request.Context())
	actorLabel, _ := context.GetUserName(c.Request.Context())

	d, err := h.service.AcceptCounterOffer(c.Request.Context(), tenantID, id, req.ProposalID, actorID, actorLabel)
	if err != nil {
		msg := err.Error()
		switch {
		case errors.Is(err, service.ErrProposalNotInCounterOffer):
			response.Conflict(c, msg)
			return
		case msg == "deal not found" || msg == "proposal not found":
			response.NotFound(c, msg)
			return
		}
		response.InternalServerError(c, msg)
		return
	}

	response.Success(c, "Counter-offer accepted successfully", d)
}
