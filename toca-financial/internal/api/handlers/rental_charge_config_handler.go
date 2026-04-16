package handlers

import (
	"math"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental_charge_config"
	"github.com/oginoino/toca/toca-financial/internal/service"
)

var _ = rental_charge_config.RentalChargeConfig{}

type RentalChargeConfigHandler struct {
	service *service.RentalChargeConfigService
}

func NewRentalChargeConfigHandler(service *service.RentalChargeConfigService) *RentalChargeConfigHandler {
	return &RentalChargeConfigHandler{service: service}
}

type CreateRentalChargeConfigRequest struct {
	ContractID      string `json:"contract_id" binding:"required"`
	TenantPartyID   string `json:"tenant_party_id" binding:"required"`
	OwnerID         string `json:"owner_id" binding:"required"`
	PropertyID      string `json:"property_id" binding:"required"`
	StartDate       time.Time `json:"start_date" binding:"required"`
	EndDate         time.Time `json:"end_date" binding:"required"`
	FirstChargeDate time.Time `json:"first_charge_date" binding:"required"`
	FirstChargeType string `json:"first_charge_type" binding:"required"`
	DefaultDueDay   int `json:"default_due_day" binding:"required,min=1,max=31"`
	MonthlyAmount   float64 `json:"monthly_amount" binding:"required,gt=0"`
}

type UpdateRentalChargeConfigRequest struct {
	FirstChargeDate time.Time `json:"first_charge_date" binding:"required"`
	DefaultDueDay   int `json:"default_due_day" binding:"required,min=1,max=31"`
}

type CreateRentalChargeConfigResponse struct {
	Config         *rental_charge_config.RentalChargeConfig `json:"config"`
	ChargesCreated int                                      `json:"charges_created"`
}

type GenerateChargesResponse struct {
	ChargesCreated int `json:"charges_created"`
}

func (h *RentalChargeConfigHandler) Create(c *gin.Context) {
	ctx := c.Request.Context()
	log := logger.FromContext(ctx).With("handler", "RentalChargeConfigHandler.Create")

	var req CreateRentalChargeConfigRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		log.Warn("invalid request payload", "error", err)
		response.ValidationError(c, err.Error())
		return
	}

	tenantID, err := context.GetTenantID(ctx)
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	monthlyCents := int64(math.Round(req.MonthlyAmount * 100))
	cfg, created, err := h.service.CreateAndGenerateCharges(
		ctx,
		req.ContractID,
		tenantID,
		req.TenantPartyID,
		req.OwnerID,
		req.PropertyID,
		req.StartDate,
		req.EndDate,
		req.FirstChargeDate,
		rental_charge_config.FirstChargeType(req.FirstChargeType),
		req.DefaultDueDay,
		monthlyCents,
	)
	if err != nil {
		log.Error("failed to create rental charge config", "error", err)
		response.InternalServerError(c, err.Error())
		return
	}

	response.Created(c, "Rental charge config created", CreateRentalChargeConfigResponse{
		Config:         cfg,
		ChargesCreated: created,
	})
}

func (h *RentalChargeConfigHandler) GetByID(c *gin.Context) {
	ctx := c.Request.Context()
	id := c.Param("id")
	log := logger.FromContext(ctx).With("handler", "RentalChargeConfigHandler.GetByID", "id", id)

	tenantID, err := context.GetTenantID(ctx)
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	cfg, err := h.service.GetByID(ctx, tenantID, id)
	if err != nil {
		log.Error("failed to get rental charge config", "error", err)
		response.InternalServerError(c, err.Error())
		return
	}
	if cfg == nil {
		response.NotFound(c, "rental charge config not found")
		return
	}

	response.Success(c, "Rental charge config retrieved", cfg)
}

func (h *RentalChargeConfigHandler) Update(c *gin.Context) {
	ctx := c.Request.Context()
	id := c.Param("id")
	log := logger.FromContext(ctx).With("handler", "RentalChargeConfigHandler.Update", "id", id)

	tenantID, err := context.GetTenantID(ctx)
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	var req UpdateRentalChargeConfigRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		log.Warn("invalid request payload", "error", err)
		response.ValidationError(c, err.Error())
		return
	}

	cfg, err := h.service.UpdateConfig(ctx, tenantID, id, req.FirstChargeDate, req.DefaultDueDay)
	if err != nil {
		if err.Error() == "first charge already paid" {
			response.Forbidden(c, err.Error())
			return
		}
		if err.Error() == "rental charge config not found" {
			response.NotFound(c, err.Error())
			return
		}
		log.Error("failed to update rental charge config", "error", err)
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Rental charge config updated", cfg)
}

func (h *RentalChargeConfigHandler) GenerateCharges(c *gin.Context) {
	ctx := c.Request.Context()
	id := c.Param("id")
	log := logger.FromContext(ctx).With("handler", "RentalChargeConfigHandler.GenerateCharges", "id", id)

	tenantID, err := context.GetTenantID(ctx)
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	created, err := h.service.GenerateChargesByID(ctx, tenantID, id)
	if err != nil {
		if err.Error() == "rental charge config not found" {
			response.NotFound(c, err.Error())
			return
		}
		log.Error("failed to generate charges", "error", err)
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Charges generated", GenerateChargesResponse{ChargesCreated: created})
}
