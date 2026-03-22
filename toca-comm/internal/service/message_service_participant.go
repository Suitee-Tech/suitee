package service

import (
	"context"
	"errors"

	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-comm/internal/domain/message"
)

// AddParticipant adds a new participant to a channel
func (s *MessageService) AddParticipant(ctx context.Context, channelID, participantID string) error {
	tenantID, err := pkgcontext.GetTenantID(ctx)
	if err != nil {
		return errors.New("tenant ID is required")
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	ch, ok := s.channels[channelID]
	if !ok || ch.TenantID != tenantID {
		return errors.New("channel not found")
	}

	// Check if already in channel
	for _, p := range ch.Participants {
		if p == participantID {
			return nil // Already a participant
		}
	}

	ch.Participants = append(ch.Participants, participantID)
	return nil
}

// RemoveParticipant removes a participant from a channel
func (s *MessageService) RemoveParticipant(ctx context.Context, channelID, participantID string) error {
	tenantID, err := pkgcontext.GetTenantID(ctx)
	if err != nil {
		return errors.New("tenant ID is required")
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	ch, ok := s.channels[channelID]
	if !ok || ch.TenantID != tenantID {
		return errors.New("channel not found")
	}

	var newParticipants []string
	for _, p := range ch.Participants {
		if p != participantID {
			newParticipants = append(newParticipants, p)
		}
	}
	ch.Participants = newParticipants
	return nil
}

// UpdateChannelStatus updates the status of a channel
func (s *MessageService) UpdateChannelStatus(ctx context.Context, channelID string, status message.ChannelStatus) error {
	tenantID, err := pkgcontext.GetTenantID(ctx)
	if err != nil {
		return errors.New("tenant ID is required")
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	ch, ok := s.channels[channelID]
	if !ok || ch.TenantID != tenantID {
		return errors.New("channel not found")
	}

	ch.Status = status
	return nil
}
