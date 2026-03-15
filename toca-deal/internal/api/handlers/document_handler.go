package handlers

import (
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-deal/internal/domain/document"
	"github.com/oginoino/toca/toca-deal/internal/service"
)

type DocumentHandler struct {
	service *service.DocumentService
}

func NewDocumentHandler(svc *service.DocumentService) *DocumentHandler {
	return &DocumentHandler{service: svc}
}

type CreateDocumentRequest struct {
	ContractID string                    `json:"contract_id" binding:"required"`
	Name       string                    `json:"name" binding:"required"`
	Category   document.Category         `json:"category" binding:"required"`
	FileType   string                    `json:"file_type" binding:"required"`
	FileSize   int64                     `json:"file_size"`
	ExpiresAt  *time.Time                `json:"expires_at,omitempty"`
	Notes      string                    `json:"notes,omitempty"`
	Signers    []document.DocumentSigner `json:"signers,omitempty"`
}

type UpdateDocumentRequest struct {
	Name      string                    `json:"name,omitempty"`
	Category  document.Category         `json:"category,omitempty"`
	Status    document.DocumentStatus   `json:"status,omitempty"`
	ExpiresAt *time.Time                `json:"expires_at,omitempty"`
	Notes     string                    `json:"notes,omitempty"`
	Signers   []document.DocumentSigner `json:"signers,omitempty"`
}

func (h *DocumentHandler) Create(c *gin.Context) {
	var req CreateDocumentRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	userID, _ := context.GetAccountID(c.Request.Context())
	d := document.New(req.ContractID, req.Name, req.Category, req.FileType, req.FileSize, userID, tenantID)
	d.ExpiresAt = req.ExpiresAt
	d.Notes = req.Notes
	if req.Signers != nil {
		d.Signers = req.Signers
	}

	if err := h.service.Create(c.Request.Context(), d); err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Created(c, "Document created successfully", d)
}

func (h *DocumentHandler) GetByID(c *gin.Context) {
	id := c.Param("id")
	d, err := h.service.GetByID(c.Request.Context(), id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": err.Error()})
		return
	}
	response.Success(c, "Document retrieved successfully", d)
}

func (h *DocumentHandler) Update(c *gin.Context) {
	id := c.Param("id")
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	var req UpdateDocumentRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	existing, err := h.service.GetByID(c.Request.Context(), id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": err.Error()})
		return
	}

	if existing.TenantID != tenantID {
		response.Forbidden(c, "access denied")
		return
	}

	if req.Name != "" {
		existing.Name = req.Name
	}
	if req.Category != "" {
		existing.Category = req.Category
	}
	if req.Status != "" {
		existing.Status = req.Status
	}
	if req.ExpiresAt != nil {
		existing.ExpiresAt = req.ExpiresAt
	}
	if req.Notes != "" {
		existing.Notes = req.Notes
	}
	if req.Signers != nil {
		existing.Signers = req.Signers
	}

	if err := h.service.Update(c.Request.Context(), existing); err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Document updated successfully", existing)
}

func (h *DocumentHandler) Delete(c *gin.Context) {
	id := c.Param("id")
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	if err := h.service.Delete(c.Request.Context(), id, tenantID); err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Document deleted successfully", nil)
}

func (h *DocumentHandler) List(c *gin.Context) {
	limit, _ := strconv.ParseInt(c.DefaultQuery("limit", "50"), 10, 64)
	offset, _ := strconv.ParseInt(c.DefaultQuery("offset", "0"), 10, 64)
	contractID := c.Query("contract_id")

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	if contractID != "" {
		docs, err := h.service.ListByContract(c.Request.Context(), contractID, tenantID)
		if err != nil {
			response.InternalServerError(c, err.Error())
			return
		}
		response.Success(c, "Documents retrieved successfully", docs)
		return
	}

	docs, total, err := h.service.List(c.Request.Context(), tenantID, limit, offset)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	page := int((offset / limit) + 1)
	response.Paginated(c, "Documents retrieved successfully", docs, page, int(limit), total)
}
