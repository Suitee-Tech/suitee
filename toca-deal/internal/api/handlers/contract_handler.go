package handlers

import (
	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-deal/internal/domain/contract"
	"github.com/oginoino/toca/toca-deal/internal/service"
)

type ContractHandler struct {
	service *service.ContractService
}

func NewContractHandler(service *service.ContractService) *ContractHandler {
	return &ContractHandler{service: service}
}

// Create godoc
// @Summary      Create contract
// @Description  Create a new contract for a deal
// @Tags         contracts
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        request body contract.CreateContractRequest true "Create Contract Request"
// @Success      201  {object}  response.Response{data=contract.Contract}
// @Failure      400  {object}  response.Response
// @Failure      403  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /contracts [post]
func (h *ContractHandler) Create(c *gin.Context) {
	var req contract.CreateContractRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	contract, err := h.service.CreateContract(c.Request.Context(), tenantID, &req)
	if err != nil {
		if err.Error() == "unauthorized" {
			response.Unauthorized(c, err.Error())
		} else if err.Error() == "deal not found" {
			response.NotFound(c, err.Error())
		} else {
			response.InternalServerError(c, err.Error())
		}
		return
	}

	response.Created(c, "Contract created successfully", contract)
}

// GetByID godoc
// @Summary      Get contract by ID
// @Description  Get a contract by its ID
// @Tags         contracts
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Contract ID"
// @Success      200  {object}  response.Response{data=contract.Contract}
// @Failure      404  {object}  response.Response
// @Failure      403  {object}  response.Response
// @Router       /contracts/{id} [get]
func (h *ContractHandler) GetByID(c *gin.Context) {
	id := c.Param("id")
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	contract, err := h.service.GetContract(c.Request.Context(), tenantID, id)
	if err != nil {
		if err.Error() == "contract not found" {
			response.NotFound(c, err.Error())
		} else if err.Error() == "unauthorized" {
			response.Unauthorized(c, err.Error())
		} else {
			response.InternalServerError(c, err.Error())
		}
		return
	}

	response.Success(c, "Contract retrieved successfully", contract)
}

func (h *ContractHandler) GetByIDInternal(c *gin.Context) {
	id := c.Param("id")
	tenantID := c.Query("tenant_id")
	if tenantID == "" {
		response.ValidationError(c, "tenant_id is required")
		return
	}

	contract, err := h.service.GetContract(c.Request.Context(), tenantID, id)
	if err != nil {
		if err.Error() == "contract not found" {
			response.NotFound(c, err.Error())
		} else {
			response.InternalServerError(c, err.Error())
		}
		return
	}

	response.Success(c, "Contract retrieved successfully", contract)
}

// ListByDeal godoc
// @Summary      List contracts by deal
// @Description  List all contracts associated with a deal
// @Tags         contracts
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        deal_id path string true "Deal ID"
// @Success      200  {object}  response.Response{data=[]contract.Contract}
// @Failure      403  {object}  response.Response
// @Failure      404  {object}  response.Response
// @Router       /deals/{id}/contracts [get]
func (h *ContractHandler) ListByDeal(c *gin.Context) {
	dealID := c.Param("id")
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	contracts, err := h.service.ListContractsByDeal(c.Request.Context(), tenantID, dealID)
	if err != nil {
		if err.Error() == "deal not found or unauthorized" {
			response.NotFound(c, err.Error())
		} else {
			response.InternalServerError(c, err.Error())
		}
		return
	}

	response.Success(c, "Contracts retrieved successfully", contracts)
}

// Update godoc
// @Summary      Update contract
// @Tags         contracts
// @Security     BearerAuth
// @Param        id path string true "Contract ID"
// @Success      200  {object}  response.Response{data=contract.Contract}
// @Router       /contracts/{id} [put]
func (h *ContractHandler) Update(c *gin.Context) {
	id := c.Param("id")
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	var req contract.CreateContractRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	updated, err := h.service.UpdateContract(c.Request.Context(), tenantID, id, &req)
	if err != nil {
		if err.Error() == "contract not found" {
			response.NotFound(c, err.Error())
		} else if err.Error() == "unauthorized" {
			response.Unauthorized(c, err.Error())
		} else {
			response.InternalServerError(c, err.Error())
		}
		return
	}

	response.Success(c, "Contract updated successfully", updated)
}

// Delete godoc
// @Summary      Delete contract
// @Tags         contracts
// @Security     BearerAuth
// @Param        id path string true "Contract ID"
// @Success      200  {object}  response.Response
// @Router       /contracts/{id} [delete]
func (h *ContractHandler) Delete(c *gin.Context) {
	id := c.Param("id")
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	if err := h.service.DeleteContract(c.Request.Context(), tenantID, id); err != nil {
		if err.Error() == "contract not found" {
			response.NotFound(c, err.Error())
		} else if err.Error() == "unauthorized" {
			response.Unauthorized(c, err.Error())
		} else {
			response.InternalServerError(c, err.Error())
		}
		return
	}

	response.Success(c, "Contract deleted successfully", nil)
}

// List
func (h *ContractHandler) List(c *gin.Context) {
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	contracts, err := h.service.ListContracts(c.Request.Context(), tenantID, nil)
	if err != nil {
		if err.Error() == "unauthorized" {
			response.Unauthorized(c, err.Error())
		} else {
			response.InternalServerError(c, err.Error())
		}
		return
	}

	response.Success(c, "Contracts retrieved successfully", contracts)
}

type SignContractRequest struct {
	SignatoryID string `json:"signatory_id" binding:"required"`
	Signature   string `json:"signature" binding:"required"`
}

// Sign godoc
// @Summary      Sign contract
// @Description  Sign a contract as a signatory
// @Tags         contracts
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Contract ID"
// @Param        request body SignContractRequest true "Sign Contract Request"
// @Success      200  {object}  response.Response{data=contract.Contract}
// @Failure      400  {object}  response.Response
// @Failure      404  {object}  response.Response
// @Failure      403  {object}  response.Response
// @Router       /contracts/{id}/sign [post]
func (h *ContractHandler) Sign(c *gin.Context) {
	id := c.Param("id")
	var req SignContractRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	contract, err := h.service.SignContract(c.Request.Context(), tenantID, id, req.SignatoryID, req.Signature)
	if err != nil {
		if err.Error() == "contract not found" {
			response.NotFound(c, err.Error())
		} else if err.Error() == "unauthorized" {
			response.Unauthorized(c, err.Error())
		} else if err.Error() == "signatory not found in contract" {
			response.ValidationError(c, err.Error())
		} else {
			response.InternalServerError(c, err.Error())
		}
		return
	}

	response.Success(c, "Contract signed successfully", contract)
}
