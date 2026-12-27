package handlers

import (
	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental"
	repository "github.com/oginoino/toca/toca-financial/internal/repositories"
	service "github.com/oginoino/toca/toca-financial/internal/services"
)

// PortalRentalHandler exposes /client-portal/rentals — Phase 5.1.
//
// Resolution flow:
//  1. Read tenant_id + account_id from JWT context.
//  2. Use crossRepo.LeadIDsForAccount to find every lead.id that has
//     metadata.account_id = caller's account_id.
//  3. Query rentals where any of those lead_ids is tenant_lead_id or
//     owner_lead_id. Returns a flat list — the frontend distinguishes
//     "tenant of" vs "owner of" by comparing each rental's IDs against
//     the set returned in step 2.
//
// Why not pass `lead_id=me` to the existing /rentals admin endpoint:
// admin-scope queries require `rentals:read` permission which clients
// don't have. The portal-scoped endpoint sits under client-portal/* which
// is gated by `RequireFunctionalRole("cliente")` instead.
type PortalRentalHandler struct {
	rentalService *service.RentalService
	crossRepo     repository.CrossTenantRepository
}

func NewPortalRentalHandler(rentalService *service.RentalService, crossRepo repository.CrossTenantRepository) *PortalRentalHandler {
	return &PortalRentalHandler{rentalService: rentalService, crossRepo: crossRepo}
}

// PortalRentalView mirrors Rental for client-portal callers while stripping
// internal agency commission and provider-routing metadata from Guarantee.
type PortalRentalView struct {
	ID                  string                          `json:"id"`
	TenantID            string                          `json:"tenant_id"`
	DealID              string                          `json:"deal_id"`
	ContractID          string                          `json:"contract_id"`
	PreviousContractIDs []string                        `json:"previous_contract_ids,omitempty"`
	PropertyID          string                          `json:"property_id"`
	TenantLeadID        string                          `json:"tenant_lead_id"`
	OwnerLeadID         string                          `json:"owner_lead_id"`
	StartDate           interface{}                     `json:"start_date"`
	EndDate             interface{}                     `json:"end_date"`
	MonthlyValueCents   int64                           `json:"monthly_value_cents"`
	Status              rental.Status                   `json:"status"`
	Guarantee           *rental.PortalGuaranteeSummary  `json:"guarantee,omitempty"`
	CreatedAt           interface{}                     `json:"created_at"`
	UpdatedAt           interface{}                     `json:"updated_at"`
}

func toPortalRentalView(r *rental.Rental) *PortalRentalView {
	if r == nil {
		return nil
	}
	return &PortalRentalView{
		ID:                  r.ID,
		TenantID:            r.TenantID,
		DealID:              r.DealID,
		ContractID:          r.ContractID,
		PreviousContractIDs: r.PreviousContractIDs,
		PropertyID:          r.PropertyID,
		TenantLeadID:        r.TenantLeadID,
		OwnerLeadID:         r.OwnerLeadID,
		StartDate:           r.StartDate,
		EndDate:             r.EndDate,
		MonthlyValueCents:   r.MonthlyValueCents,
		Status:              r.Status,
		Guarantee:           r.Guarantee.ToPortalSummary(),
		CreatedAt:           r.CreatedAt,
		UpdatedAt:           r.UpdatedAt,
	}
}

// PortalRentalDTO mirrors RentalDTO but adds a "my_role" hint so the
// frontend doesn't need to recompute it from tenant_lead_id/owner_lead_id.
type PortalRentalDTO struct {
	Rental *PortalRentalView `json:"rental"`
	MyRole string            `json:"my_role"` // "tenant" / "owner" / "both"
}

// ListMine handles GET /api/v1/client-portal/rentals.
func (h *PortalRentalHandler) ListMine(c *gin.Context) {
	scopes, ok := resolvePortalScopes(c, h.crossRepo, 401)
	if !ok {
		return
	}
	if len(scopes) == 0 {
		response.Success(c, "Rentals retrieved successfully", []PortalRentalDTO{})
		return
	}

	out := make([]PortalRentalDTO, 0)
	for _, sc := range scopes {
		rentals, err := h.rentalService.ListForLeadIDs(c.Request.Context(), sc.TenantID, sc.LeadIDs)
		if err != nil {
			respondInternalError(c, err)
			return
		}

		leadSet := make(map[string]bool, len(sc.LeadIDs))
		for _, id := range sc.LeadIDs {
			leadSet[id] = true
		}

		for _, r := range rentals {
			role := ""
			isTenant := leadSet[r.TenantLeadID]
			isOwner := leadSet[r.OwnerLeadID]
			switch {
			case isTenant && isOwner:
				role = "both"
			case isTenant:
				role = "tenant"
			case isOwner:
				role = "owner"
			}
			out = append(out, PortalRentalDTO{Rental: toPortalRentalView(r), MyRole: role})
		}
	}

	response.Success(c, "Rentals retrieved successfully", out)
}
