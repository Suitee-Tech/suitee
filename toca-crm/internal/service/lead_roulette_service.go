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

func (s *LeadRouletteService) AddBrokerToRoulette(ctx context.Context, tenantID, brokerID string, weight int) error {
cfg, err := s.rouletteRepo.GetConfig(ctx, tenantID)
if err != nil {
return err
}

// Add broker to ActiveBrokers if not already present
found := false
for _, b := range cfg.ActiveBrokers {
if b == brokerID {
found = true
break
}
}

if !found {
cfg.ActiveBrokers = append(cfg.ActiveBrokers, brokerID)
}

return s.rouletteRepo.UpdateConfig(ctx, cfg)
}
