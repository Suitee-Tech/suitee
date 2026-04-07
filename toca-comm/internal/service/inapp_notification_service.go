package service

import (
	"context"

	"github.com/oginoino/toca/toca-comm/internal/domain/notification"
	"github.com/oginoino/toca/toca-comm/internal/repository"
)

type InAppNotificationService struct {
	repo repository.InAppNotificationRepository
	hub  *Hub
}

func NewInAppNotificationService(repo repository.InAppNotificationRepository, hub *Hub) *InAppNotificationService {
	return &InAppNotificationService{
		repo: repo,
		hub:  hub,
	}
}

func (s *InAppNotificationService) Create(ctx context.Context, tenantID, userID string, notifType notification.InAppType, priority notification.Priority, title, content, link string, data map[string]interface{}) error {
	n := notification.NewInApp(tenantID, userID, notifType, priority, title, content, link, data)
	err := s.repo.Create(ctx, n)
	if err != nil {
		return err
	}

	if s.hub != nil {
		s.hub.BroadcastEvent(tenantID, []string{userID}, "inapp_notification", n)
	}

	return nil
}

func (s *InAppNotificationService) List(ctx context.Context, tenantID, userID string, limit, offset int) ([]*notification.InAppNotification, int, error) {
	return s.repo.List(ctx, tenantID, userID, limit, offset)
}

func (s *InAppNotificationService) GetUnreadCount(ctx context.Context, tenantID, userID string) (int, error) {
	return s.repo.GetUnreadCount(ctx, tenantID, userID)
}

func (s *InAppNotificationService) MarkAsRead(ctx context.Context, id, tenantID, userID string) error {
	return s.repo.MarkAsRead(ctx, id, tenantID, userID)
}

func (s *InAppNotificationService) MarkAllAsRead(ctx context.Context, tenantID, userID string) error {
	return s.repo.MarkAllAsRead(ctx, tenantID, userID)
}
