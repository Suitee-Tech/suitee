package service

import (
	"context"
	"errors"

	pkgcontext "github.com/oginoino/toca/pkg/context"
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
