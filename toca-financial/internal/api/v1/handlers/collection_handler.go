package handlers

import (
	"errors"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/pkg/validation"
	"github.com/oginoino/toca/toca-financial/internal/domain/collection"
	"github.com/oginoino/toca/toca-financial/internal/service"
)

// Force usage of collection package for Swagger
var _ = collection.Collection{}

type CollectionHandler struct {
	service *service.CollectionService
}

func NewCollectionHandler(service *service.CollectionService) *CollectionHandler {
	return &CollectionHandler{service: service}
}

type CreateCollectionRequest struct {
	ContractID  string   `json:"contract_id" binding:"required"`
	DebtorID    string   `json:"debtor_id" binding:"required"`
	DebtorName  string   `json:"debtor_name" binding:"required"`
	TotalDebt   float64  `json:"total_debt" binding:"required,gt=0"`
	DaysOverdue int      `json:"days_overdue" binding:"required,gt=0"`
	ChargeIDs   []string `json:"charge_ids" binding:"required"`
}

type UpdateCollectionRequest struct {
	DebtorName       string            `json:"debtor_name"`
	TotalDebt        float64           `json:"total_debt"`
	DaysOverdue      int               `json:"days_overdue"`
	Status           collection.Status `json:"status"`
	NegotiatedAmount *float64          `json:"negotiated_amount,omitempty"`
	NegotiatedDate   *time.Time        `json:"negotiated_date,omitempty"`
	Notes            string            `json:"notes"`
}

type AddActionRequest struct {
	Type        string `json:"type" binding:"required"`
	Description string `json:"description" binding:"required"`
	UserID      string `json:"user_id" binding:"required"`
}

// JudicialProcessRequest — corpo de POST /collections/:id/judicial (#448).
// O mesmo endpoint cria e atualiza: reenviar atualiza os campos.
type JudicialProcessRequest struct {
	CaseNumber  string     `json:"case_number" binding:"required"` // número CNJ
	Court       string     `json:"court" binding:"required"`       // vara / comarca
	LawyerName  string     `json:"lawyer_name"`
	LawyerOAB   string     `json:"lawyer_oab"`
	LawyerEmail string     `json:"lawyer_email"`
	LawyerPhone string     `json:"lawyer_phone"`
	ClaimValue  float64    `json:"claim_value"`
	Status      string     `json:"status"` // vazio → EM_TRAMITE
	NextHearing *time.Time `json:"next_hearing,omitempty"`
	Notes       string     `json:"notes"`
}

// Create godoc
// @Summary      Create collection
// @Description  Create a new collection case
// @Tags         collections
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        request body handlers.CreateCollectionRequest true "Create Collection Request"
// @Success      201  {object}  response.Response{data=collection.Collection}
// @Failure      400  {object}  response.Response
// @Failure      403  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /collections [post]
func (h *CollectionHandler) Create(c *gin.Context) {
	var req CreateCollectionRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	coll, err := h.service.Create(c.Request.Context(), req.ContractID, req.DebtorID, req.DebtorName, tenantID, req.TotalDebt, req.DaysOverdue, req.ChargeIDs)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Created(c, "Collection created successfully", coll)
}

// List godoc
// @Summary      List collections
// @Description  List collection cases with pagination and filters
// @Tags         collections
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        status query string false "Status"
// @Param        limit query int false "Limit"
// @Param        offset query int false "Offset"
// @Success      200  {object}  response.Response{data=[]collection.Collection}
// @Failure      403  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /collections [get]
func (h *CollectionHandler) List(c *gin.Context) {
	limit, _ := strconv.ParseInt(c.DefaultQuery("limit", "50"), 10, 64)
	offset, _ := strconv.ParseInt(c.DefaultQuery("offset", "0"), 10, 64)
	status := c.Query("status")

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	collections, total, err := h.service.List(c.Request.Context(), tenantID, status, limit, offset)
	if err != nil {
		if isNotImplemented(err) {
			page := int((offset / limit) + 1)
			response.Paginated(c, "Collections retrieved successfully", []*collection.Collection{}, page, int(limit), 0)
			return
		}
		response.InternalServerError(c, err.Error())
		return
	}

	page := int((offset / limit) + 1)
	response.Paginated(c, "Collections retrieved successfully", collections, page, int(limit), total)
}

// GetByID godoc
// @Summary      Get collection by ID
// @Description  Get a collection case by its ID
// @Tags         collections
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Collection ID"
// @Success      200  {object}  response.Response{data=collection.Collection}
// @Failure      404  {object}  response.Response
// @Router       /collections/{id} [get]
func (h *CollectionHandler) GetByID(c *gin.Context) {
	id := c.Param("id")
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	coll, err := h.service.GetByID(c.Request.Context(), tenantID, id)
	if err != nil {
		response.NotFound(c, err.Error())
		return
	}
	response.Success(c, "Collection retrieved successfully", coll)
}

// Update godoc
// @Summary      Update collection
// @Description  Update an existing collection case
// @Tags         collections
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Collection ID"
// @Param        request body handlers.UpdateCollectionRequest true "Update Collection Request"
// @Success      200  {object}  response.Response{data=collection.Collection}
// @Failure      400  {object}  response.Response
// @Failure      403  {object}  response.Response
// @Failure      404  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /collections/{id} [put]
func (h *CollectionHandler) Update(c *gin.Context) {
	id := c.Param("id")
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	var req UpdateCollectionRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	existing, err := h.service.GetByID(c.Request.Context(), tenantID, id)
	if err != nil {
		response.NotFound(c, err.Error())
		return
	}

	if req.DebtorName != "" {
		existing.DebtorName = req.DebtorName
	}
	if req.TotalDebt > 0 {
		existing.TotalDebt = req.TotalDebt
	}
	if req.DaysOverdue > 0 {
		existing.DaysOverdue = req.DaysOverdue
	}
	if req.Status != "" {
		existing.Status = req.Status
	}
	existing.NegotiatedAmount = req.NegotiatedAmount
	existing.NegotiatedDate = req.NegotiatedDate
	if req.Notes != "" {
		existing.Notes = req.Notes
	}

	if err := h.service.Update(c.Request.Context(), existing); err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Collection updated successfully", existing)
}

// AddAction godoc
// @Summary      Add action to collection
// @Description  Add a collection action
// @Tags         collections
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Collection ID"
// @Param        request body handlers.AddActionRequest true "Add Action Request"
// @Success      200  {object}  response.Response
// @Failure      400  {object}  response.Response
// @Failure      404  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /collections/{id}/actions [post]
func (h *CollectionHandler) AddAction(c *gin.Context) {
	id := c.Param("id")

	var req AddActionRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	action := collection.Action{
		Date:        time.Now(),
		Type:        req.Type,
		Description: req.Description,
		UserID:      req.UserID,
	}

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	if err := h.service.AddAction(c.Request.Context(), tenantID, id, action); err != nil {
		if err.Error() == "collection not found" {
			response.NotFound(c, err.Error())
		} else {
			response.InternalServerError(c, err.Error())
		}
		return
	}

	response.Success(c, "Action added successfully", nil)
}

// SetJudicial godoc
// @Summary      Register judicial process
// @Description  Registers or updates the judicial process metadata of a collection and escalates it to JUDICIAL
// @Tags         collections
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Collection ID"
// @Param        request body handlers.JudicialProcessRequest true "Judicial Process Request"
// @Success      200  {object}  response.Response{data=collection.Collection}
// @Failure      400  {object}  response.Response
// @Failure      404  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /collections/{id}/judicial [post]
func (h *CollectionHandler) SetJudicial(c *gin.Context) {
	id := c.Param("id")
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	var req JudicialProcessRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	actor, _ := context.GetAccountID(c.Request.Context())
	jp := collection.JudicialProcess{
		CaseNumber: req.CaseNumber,
		Court:      req.Court,
		Lawyer: collection.Lawyer{
			Name:  req.LawyerName,
			OAB:   req.LawyerOAB,
			Email: req.LawyerEmail,
			Phone: req.LawyerPhone,
		},
		ClaimValue:  req.ClaimValue,
		Status:      collection.JudicialStatus(req.Status),
		NextHearing: req.NextHearing,
		Notes:       req.Notes,
	}

	coll, err := h.service.SetJudicialProcess(c.Request.Context(), tenantID, id, jp, actor)
	if err != nil {
		switch {
		case errors.Is(err, service.ErrInvalidJudicial):
			response.ValidationError(c, err.Error())
		case err.Error() == "collection not found":
			response.NotFound(c, err.Error())
		default:
			response.InternalServerError(c, err.Error())
		}
		return
	}

	response.Success(c, "Judicial process registered successfully", coll)
}

// GetJudicial godoc
// @Summary      Get judicial process
// @Description  Returns the judicial process metadata of a collection
// @Tags         collections
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Collection ID"
// @Success      200  {object}  response.Response{data=collection.JudicialProcess}
// @Failure      404  {object}  response.Response
// @Router       /collections/{id}/judicial [get]
func (h *CollectionHandler) GetJudicial(c *gin.Context) {
	id := c.Param("id")
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	coll, err := h.service.GetByID(c.Request.Context(), tenantID, id)
	if err != nil {
		response.NotFound(c, err.Error())
		return
	}
	if coll.Judicial == nil {
		response.NotFound(c, "no judicial process registered for this collection")
		return
	}

	response.Success(c, "Judicial process retrieved successfully", coll.Judicial)
}
