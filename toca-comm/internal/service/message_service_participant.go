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

	ch, err := s.repo.GetChannel(ctx, channelID, tenantID)
	if err != nil {
		return err
	}
	if err := s.checkParticipant(ctx, ch); err != nil {
		return err
	}

	// Check if already in channel
	for _, p := range ch.Participants {
		if p == participantID {
			return nil // Already a participant
		}
	}

	ch.Participants = append(ch.Participants, participantID)
	err = s.repo.UpdateChannelParticipants(ctx, channelID, ch.Participants)
	if err != nil {
		return err
	}

	if s.hub != nil {
		// Broadcast to all participants (including the new one)
		s.hub.BroadcastEvent(tenantID, ch.Participants, "participant_added", map[string]interface{}{
			"channel_id":     channelID,
			"participant_id": participantID,
		})
		// For the new participant, they also need to know the channel exists
		s.hub.BroadcastEvent(tenantID, []string{participantID}, "channel_created", ch)
	}

	return nil
}

// RemoveParticipant removes a participant from a channel
func (s *MessageService) RemoveParticipant(ctx context.Context, channelID, participantID string) error {
	tenantID, err := pkgcontext.GetTenantID(ctx)
	if err != nil {
		return errors.New("tenant ID is required")
	}

	ch, err := s.repo.GetChannel(ctx, channelID, tenantID)
	if err != nil {
		return err
	}
	if err := s.checkParticipant(ctx, ch); err != nil {
		return err
	}

	var newParticipants []string
	for _, p := range ch.Participants {
		if p != participantID {
			newParticipants = append(newParticipants, p)
		}
	}

	if len(newParticipants) != len(ch.Participants) {
		err = s.repo.UpdateChannelParticipants(ctx, channelID, newParticipants)
		if err != nil {
			return err
		}
		if s.hub != nil {
			// Notify remaining participants
			if len(newParticipants) > 0 {
				s.hub.BroadcastEvent(tenantID, newParticipants, "participant_removed", map[string]interface{}{
					"channel_id":     channelID,
					"participant_id": participantID,
				})
			}
			// Notify the removed participant to close the channel
			s.hub.BroadcastEvent(tenantID, []string{participantID}, "channel_removed", map[string]interface{}{
				"channel_id": channelID,
			})
		}
		return nil
	}

	return nil
}

// UpdateChannelStatus updates the status of a channel
func (s *MessageService) UpdateChannelStatus(ctx context.Context, channelID string, status message.ChannelStatus) error {
	tenantID, err := pkgcontext.GetTenantID(ctx)
	if err != nil {
		return errors.New("tenant ID is required")
	}

	ch, err := s.repo.GetChannel(ctx, channelID, tenantID)
	if err != nil {
		return err
	}
	if err := s.checkParticipant(ctx, ch); err != nil {
		return err
	}

	if err := s.repo.UpdateChannelStatus(ctx, channelID, status); err != nil {
		return err
	}

	if s.hub != nil {
		s.hub.BroadcastEvent(tenantID, ch.Participants, "channel_updated", map[string]interface{}{
			"channel_id": channelID,
			"status":     status,
		})
	}
	return nil
}
