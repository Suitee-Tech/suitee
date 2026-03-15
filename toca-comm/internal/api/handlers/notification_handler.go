package handlers

import (
	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-comm/internal/domain/notification"
	"github.com/oginoino/toca/toca-comm/internal/service"
)

// Force usage of notification package for Swagger
var _ = notification.Notification{}

type NotificationHandler struct {
	service *service.NotificationService
}

func NewNotificationHandler(service *service.NotificationService) *NotificationHandler {
	return &NotificationHandler{service: service}
}

type SendNotificationRequest struct {
	Type      notification.Type `json:"type" binding:"required"`
	Recipient string            `json:"recipient" binding:"required"`
	Subject   string            `json:"subject"`
	Content   string            `json:"content" binding:"required"`
}

// Send godoc
// @Summary      Send notification
// @Description  Send a notification to a recipient
// @Tags         notifications
// @Accept       json
// @Produce      json
// @Param        request body handlers.SendNotificationRequest true "Send Notification Request"
// @Success      200  {object}  response.Response{data=notification.Notification}
// @Failure      400  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /notifications/send [post]
func (h *NotificationHandler) Send(c *gin.Context) {
	var req SendNotificationRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	n := notification.New(req.Type, req.Recipient, req.Subject, req.Content)

	// In a real system, we might enqueue this for background processing
	if err := h.service.Send(c.Request.Context(), n); err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Notification sent successfully", n)
}
