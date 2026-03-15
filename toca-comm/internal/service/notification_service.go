package service

import (
	"context"
	"log"
	"time"

	"github.com/oginoino/toca/toca-comm/internal/domain/notification"
)

type NotificationService struct {
	// In a real implementation, we would inject providers (EmailProvider, SMSProvider) here
}

func NewNotificationService() *NotificationService {
	return &NotificationService{}
}

func (s *NotificationService) Send(ctx context.Context, n *notification.Notification) error {
	// Simulate sending
	log.Printf("Sending notification: Type=%s, Recipient=%s, Subject=%s", n.Type, n.Recipient, n.Subject)

	// Simulate processing time
	time.Sleep(100 * time.Millisecond)

	// Update status
	n.Status = notification.StatusSent
	now := time.Now()
	n.SentAt = &now

	log.Printf("Notification sent successfully: ID=%s", n.ID)
	return nil
}
