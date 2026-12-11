package service

import (
	"context"
	"strings"
	"testing"

	"github.com/oginoino/toca/toca-comm/internal/domain/notification"
)

func TestNotificationService_WhatsAppNotWired_ReturnsDescriptiveError(t *testing.T) {
	svc := NewNotificationService(nil)
	n := notification.New(notification.TypeWhatsApp, "5511999999999", "subj", "body")
	err := svc.Send(context.Background(), n)
	if err == nil {
		t.Fatal("expected error when OpenWA is not wired, got nil")
	}
	if !strings.Contains(strings.ToLower(err.Error()), "openwa") {
		t.Errorf("expected error mentioning openwa, got %q", err.Error())
	}
}
