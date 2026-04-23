package service

import (
	"context"
	"errors"
	"time"

	"github.com/oginoino/toca/toca-comm/internal/domain/notification"
)

type NotificationService struct {
	emailService *EmailService
}

func NewNotificationService(emailService *EmailService) *NotificationService {
	return &NotificationService{emailService: emailService}
}

func (s *NotificationService) Send(ctx context.Context, n *notification.Notification) error {
	if n.Type != notification.TypeEmail {
		return errors.New("notification type not supported")
	}
	if s.emailService == nil {
		return errors.New("email service not configured")
	}
	if err := s.emailService.SendRawEmail(ctx, n.Recipient, n.Subject, n.Content); err != nil {
		n.Status = notification.StatusFailed
		n.Error = err.Error()
		return err
	}

	// Update status
	n.Status = notification.StatusSent
	now := time.Now()
	n.SentAt = &now
	return nil
}
