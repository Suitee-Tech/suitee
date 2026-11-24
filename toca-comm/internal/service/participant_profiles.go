package service

import (
	"context"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/toca-comm/internal/domain/message"
)

type participantProfileRepository interface {
	GetParticipantProfiles(context.Context, string, []string) ([]message.ParticipantProfile, error)
}

func (s *MessageService) participantProfiles(ctx context.Context, tenantID string, ids []string) []message.ParticipantProfile {
	repo, ok := s.repo.(participantProfileRepository)
	if !ok {
		return nil
	}
	profiles, err := repo.GetParticipantProfiles(pkgcontext.WithTenantID(ctx, tenantID), tenantID, ids)
	if err != nil {
		logger.WarnContext(ctx, "participant_profiles: failed to load profiles", "error", err.Error())
		return nil
	}
	return profiles
}

func applySenderProfile(msg *message.Message, profiles []message.ParticipantProfile) {
	if msg == nil {
		return
	}
	for _, p := range profiles {
		if p.ID != msg.SenderID {
			continue
		}
		if p.Name != "" {
			msg.SenderName = p.Name
		}
		if p.AvatarURL != "" {
			msg.SenderAvatarURL = p.AvatarURL
		}
		return
	}
}

func (s *MessageService) enrichChannels(ctx context.Context, channels []*message.Channel) {
	byTenant := map[string][]string{}
	for _, ch := range channels {
		if ch != nil {
			byTenant[ch.TenantID] = append(byTenant[ch.TenantID], ch.Participants...)
		}
	}
	for tenantID, ids := range byTenant {
		unique := []string{}
		seen := map[string]bool{}
		for _, id := range ids {
			if !seen[id] {
				seen[id] = true
				unique = append(unique, id)
			}
		}
		profiles := s.participantProfiles(ctx, tenantID, unique)
		for _, ch := range channels {
			if ch == nil || ch.TenantID != tenantID {
				continue
			}
			ch.ParticipantProfiles = nil
			for _, id := range ch.Participants {
				for _, p := range profiles {
					if p.ID == id {
						ch.ParticipantProfiles = append(ch.ParticipantProfiles, p)
						break
					}
				}
			}
			applySenderProfile(ch.LastMessage, ch.ParticipantProfiles)
		}
	}

	// Para canais WhatsApp sem channel.info, buscar lead no CRM e popular o
	// painel lateral com nome, status e link para o CRM.
	if s.crmClient == nil {
		return
	}
	for _, ch := range channels {
		if ch == nil || ch.Info != nil {
			continue
		}
		if ch.Type != message.ChannelTypeWhatsApp || ch.ExternalPhone == "" {
			continue
		}
		lead, err := s.crmClient.FindLeadByPhone(ctx, ch.TenantID, ch.ExternalPhone)
		if err != nil {
			logger.WarnContext(ctx, "enrichChannels: FindLeadByPhone error", "phone", ch.ExternalPhone, "error", err.Error())
			continue
		}
		info := BuildWhatsAppChannelInfo(lead, ch.ExternalPhone)
		if info != nil {
			ch.Info = info
		}
	}
}
