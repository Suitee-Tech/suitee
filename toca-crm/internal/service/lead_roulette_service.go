package service

import (
	"context"
	"github.com/oginoino/toca/toca-crm/internal/domain/broker"
	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
)

type LeadRouletteService struct {
	rouletteRepo lead.RouletteRepository
	brokerRepo   broker.Repository
}

func NewLeadRouletteService(
	rRepo lead.RouletteRepository,
	bRepo broker.Repository,
) *LeadRouletteService {
return &LeadRouletteService{
rouletteRepo: rRepo,
brokerRepo:   bRepo,
}
}

// In a real refactor, all roulette related methods from LeadService would move here.
// For now, to fix the build, we just keep the shell as requested by the phase 2 instructions.



func (s *LeadRouletteService) GetRoulette(ctx context.Context, tenantID string) (*lead.RouletteConfig, error) {
	return s.rouletteRepo.GetConfig(ctx, tenantID)
}

func (s *LeadRouletteService) UpdateConfig(ctx context.Context, tenantID string, req lead.UpdateRouletteConfigDTO) (*lead.RouletteConfig, error) {
	cfg, err := s.rouletteRepo.GetConfig(ctx, tenantID)
	if err != nil {
		return nil, err
	}

	if req.Enabled != nil {
		cfg.Enabled = *req.Enabled
	}
	if req.ActiveBrokers != nil {
		cfg.ActiveBrokers = req.ActiveBrokers
	}
	if req.StageBrokerPools != nil {
		cfg.StageBrokerPools = req.StageBrokerPools
	}
	if req.DistMethod != nil {
		cfg.DistMethod = *req.DistMethod
	}
	if req.RespectSpecialty != nil {
		cfg.RespectSpecialty = *req.RespectSpecialty
	}
	if req.RespectRegion != nil {
		cfg.RespectRegion = *req.RespectRegion
	}
	if req.RespectSchedule != nil {
		cfg.RespectSchedule = *req.RespectSchedule
	}
	if req.AutoCapLimit != nil {
		cfg.AutoCapLimit = *req.AutoCapLimit
	}
	if req.SLATiers != nil {
		cfg.SLATiers = req.SLATiers
	}
	if req.Escalation != nil {
		cfg.Escalation = req.Escalation
	}
	if req.NotifChannels != nil {
		cfg.NotifChannels = req.NotifChannels
	}
	if req.QualFields != nil {
		cfg.QualFields = req.QualFields
	}

	if err := s.rouletteRepo.UpdateConfig(ctx, cfg); err != nil {
		return nil, err
	}

	return cfg, nil
}
