package handlers

import (
	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/response"
)

// AddParticipantRequest holds the payload for adding a participant
type AddParticipantRequest struct {
	ParticipantID string `json:"participant_id" binding:"required"`
}

// AddParticipant godoc
// @Summary      Add participant to channel
// @Description  Adds a participant to an existing channel
// @Tags         messages
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Channel ID"
// @Param        request body handlers.AddParticipantRequest true "Add Participant Request"
// @Success      200  {object}  response.Response
// @Failure      400  {object}  response.Response
// @Failure      401  {object}  response.Response
// @Failure      404  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /channels/{id}/participants [post]
func (h *MessageHandler) AddParticipant(c *gin.Context) {
	channelID := c.Param("id")

	var req AddParticipantRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	if err := h.service.AddParticipant(c.Request.Context(), channelID, req.ParticipantID); err != nil {
		if err.Error() == "channel not found" {
			response.NotFound(c, err.Error())
			return
		}
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Participant added successfully", nil)
}
