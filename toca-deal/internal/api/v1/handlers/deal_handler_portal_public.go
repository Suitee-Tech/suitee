package handlers

import (
	"encoding/base64"
	"errors"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
)

// Token-based public portal endpoints remain separate from authenticated client
// portal endpoints because their authorization models differ.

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
