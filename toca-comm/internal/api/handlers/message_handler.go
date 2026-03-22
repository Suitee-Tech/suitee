package handlers

import (
	"context"
	"strconv"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-comm/internal/domain/message"
	"github.com/oginoino/toca/toca-comm/internal/service"
)

// Force usage of message package for Swagger
var _ = message.Channel{}

type MessageHandler struct {
	service *service.MessageService
}

func NewMessageHandler(service *service.MessageService) *MessageHandler {
	return &MessageHandler{service: service}
}

// CreateChannelRequest holds the payload for creating a channel
type CreateChannelRequest struct {
	Name         string             `json:"name" binding:"required"`
	Type         message.ChannelType `json:"type" binding:"required"`
	Participants []string           `json:"participants"`
	EntityID     string             `json:"entity_id"`
	EntityType   string             `json:"entity_type"`
}

// SendMessageRequest holds the payload for sending a message
type SendMessageRequest struct {
	Content string `json:"content" binding:"required"`
}

// CreateChannel godoc
// @Summary      Create a messaging channel
// @Description  Creates a new channel (direct, group, support, lead, deal) for the tenant
// @Tags         messages
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        request body handlers.CreateChannelRequest true "Create Channel Request"
// @Success      201  {object}  response.Response{data=message.Channel}
// @Failure      400  {object}  response.Response
// @Failure      401  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /channels [post]
func (h *MessageHandler) CreateChannel(c *gin.Context) {
	var req CreateChannelRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	ch, err := h.service.CreateChannel(c.Request.Context(), req.Name, req.Type, req.Participants, req.EntityID, req.EntityType)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Created(c, "Channel created successfully", ch)
}

// ListChannels godoc
// @Summary      List channels
// @Description  Returns all channels for the current tenant
// @Tags         messages
// @Produce      json
// @Security     BearerAuth
// @Param        entity_id query string false "Filter by entity ID (lead/deal)"
// @Success      200  {object}  response.Response{data=[]message.Channel}
// @Failure      401  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /channels [get]
func (h *MessageHandler) ListChannels(c *gin.Context) {
	entityID := c.Query("entity_id")

	channels, err := h.service.ListChannels(c.Request.Context(), entityID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	if channels == nil {
		channels = []*message.Channel{}
	}

	response.Success(c, "Channels retrieved successfully", channels)
}

// GetChannel godoc
// @Summary      Get a channel
// @Description  Returns a single channel by ID
// @Tags         messages
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Channel ID"
// @Success      200  {object}  response.Response{data=message.Channel}
// @Failure      401  {object}  response.Response
// @Failure      404  {object}  response.Response
// @Router       /channels/{id} [get]
func (h *MessageHandler) GetChannel(c *gin.Context) {
	id := c.Param("id")

	ch, err := h.service.GetChannel(c.Request.Context(), id)
	if err != nil {
		response.NotFound(c, err.Error())
		return
	}

	response.Success(c, "Channel retrieved successfully", ch)
}

// SendMessage godoc
// @Summary      Send a message
// @Description  Sends a message to a channel
// @Tags         messages
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Channel ID"
// @Param        request body handlers.SendMessageRequest true "Send Message Request"
// @Success      201  {object}  response.Response{data=message.Message}
// @Failure      400  {object}  response.Response
// @Failure      401  {object}  response.Response
// @Failure      404  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /channels/{id}/messages [post]
func (h *MessageHandler) SendMessage(c *gin.Context) {
	channelID := c.Param("id")

	var req SendMessageRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	// Pass the actual sender name if available from context/token
	ctx := c.Request.Context()
	
	// Middleware sets "email" and "role", we can use email as a fallback if name isn't there
	// But let's check if there's any user_name or email we can use
	name := c.GetString("user_name")
	if name == "" {
		name = c.GetString("email")
	}
	if name != "" {
		ctx = context.WithValue(ctx, "sender_name", name)
	}

	msg, err := h.service.SendMessage(ctx, channelID, req.Content)
	if err != nil {
		if err.Error() == "channel not found" {
			response.NotFound(c, err.Error())
			return
		}
		response.InternalServerError(c, err.Error())
		return
	}

	response.Created(c, "Message sent successfully", msg)
}

// GetMessages godoc
// @Summary      Get messages in a channel
// @Description  Returns paginated messages for a channel
// @Tags         messages
// @Produce      json
// @Security     BearerAuth
// @Param        id     path  string true  "Channel ID"
// @Param        limit  query int    false "Limit (default 50)"
// @Param        offset query int    false "Offset (default 0)"
// @Success      200  {object}  response.Response
// @Failure      401  {object}  response.Response
// @Failure      404  {object}  response.Response
// @Router       /channels/{id}/messages [get]
func (h *MessageHandler) GetMessages(c *gin.Context) {
	channelID := c.Param("id")
	limit, _ := strconv.Atoi(c.DefaultQuery("limit", "50"))
	offset, _ := strconv.Atoi(c.DefaultQuery("offset", "0"))

	msgs, total, err := h.service.GetMessages(c.Request.Context(), channelID, limit, offset)
	if err != nil {
		if err.Error() == "channel not found" {
			response.NotFound(c, err.Error())
			return
		}
		response.InternalServerError(c, err.Error())
		return
	}
	if msgs == nil {
		msgs = []*message.Message{}
	}

	response.Success(c, "Messages retrieved successfully", gin.H{
		"messages": msgs,
		"total":    total,
		"limit":    limit,
		"offset":   offset,
	})
}

// MarkRead godoc
// @Summary      Mark messages as read
// @Description  Marks all messages in a channel as read for the calling user
// @Tags         messages
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Channel ID"
// @Success      200  {object}  response.Response
// @Failure      401  {object}  response.Response
// @Failure      404  {object}  response.Response
// @Router       /channels/{id}/read [post]
func (h *MessageHandler) MarkRead(c *gin.Context) {
	channelID := c.Param("id")

	if err := h.service.MarkRead(c.Request.Context(), channelID); err != nil {
		if err.Error() == "channel not found" {
			response.NotFound(c, err.Error())
			return
		}
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Messages marked as read", nil)
}
