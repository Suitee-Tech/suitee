package handlers

import (
	"strconv"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/pkg/validation"
	"github.com/oginoino/toca/toca-financial/internal/domain/commission"
	"github.com/oginoino/toca/toca-financial/internal/service"
)

// Force usage of commission package for Swagger
var _ = commission.Commission{}

type CommissionHandler struct {
	service *service.CommissionService
}

func NewCommissionHandler(service *service.CommissionService) *CommissionHandler {
	return &CommissionHandler{service: service}
}

type CreateCommissionRequest struct {
	DealID   string  `json:"deal_id" binding:"required"`
	BrokerID string  `json:"broker_id" binding:"required"`
	Amount   float64 `json:"amount" binding:"required,gt=0"`
}

// Create godoc
// @Summary      Create commission
// @Description  Create a new commission
// @Tags         commissions
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        request body handlers.CreateCommissionRequest true "Create Commission Request"
// @Success      201  {object}  response.Response{data=commission.Commission}
// @Failure      400  {object}  response.Response
// @Failure      403  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /commissions [post]
func (h *CommissionHandler) Create(c *gin.Context) {
	var req CreateCommissionRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		// Fallback or error if tenant is mandatory
		// For now assume tenantID is required for multi-tenancy
		response.Forbidden(c, "tenant context required")
		return
	}

	comm, err := h.service.Create(c.Request.Context(), req.DealID, req.BrokerID, req.Amount, tenantID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Created(c, "Commission created successfully", comm)
}

// List godoc
// @Summary      List commissions
// @Description  List commissions with pagination
// @Tags         commissions
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        limit query int false "Limit"
// @Param        offset query int false "Offset"
// @Success      200  {object}  response.Response{data=[]commission.Commission}
// @Failure      403  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /commissions [get]
func (h *CommissionHandler) List(c *gin.Context) {
	limit, _ := strconv.ParseInt(c.DefaultQuery("limit", "10"), 10, 64)
	offset, _ := strconv.ParseInt(c.DefaultQuery("offset", "0"), 10, 64)

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	commissions, total, err := h.service.List(c.Request.Context(), tenantID, limit, offset)
	if err != nil {
		if isNotImplemented(err) {
			page := int((offset / limit) + 1)
			response.Paginated(c, "Commissions retrieved successfully", []*commission.Commission{}, page, int(limit), 0)
			return
		}
		response.InternalServerError(c, err.Error())
		return
	}

	page := int((offset / limit) + 1)
	response.Paginated(c, "Commissions retrieved successfully", commissions, page, int(limit), total)
}

// GetByID godoc
// @Summary      Get commission by ID
// @Description  Get a commission by its ID
// @Tags         commissions
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Commission ID"
// @Success      200  {object}  response.Response{data=commission.Commission}
// @Failure      404  {object}  response.Response
// @Router       /commissions/{id} [get]
func (h *CommissionHandler) GetByID(c *gin.Context) {
	id := c.Param("id")
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	comm, err := h.service.GetByID(c.Request.Context(), tenantID, id)
	if err != nil {
		response.NotFound(c, err.Error())
		return
	}
	response.Success(c, "Commission retrieved successfully", comm)
}
