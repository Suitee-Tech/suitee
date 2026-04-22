package service

import (
	"context"
	"time"

	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
)

type LeadSLAService struct {
	leadRepo     lead.Repository
	rouletteRepo lead.RouletteRepository
	eventBus     events.EventBus
}

func NewLeadSLAService(lRepo lead.Repository, rRepo lead.RouletteRepository, eBus events.EventBus) *LeadSLAService {
	return &LeadSLAService{
		leadRepo:     lRepo,
		rouletteRepo: rRepo,
		eventBus:     eBus,
	}
}

func (s *LeadSLAService) RunSLAWorker() {
	ticker := time.NewTicker(1 * time.Minute)
	for range ticker.C {
		s.CheckSLAViolations(context.Background())
	}
}

func (s *LeadSLAService) CheckSLAViolations(ctx context.Context) error {
	tenantIDs, err := s.rouletteRepo.ListEnabledTenantIDs(ctx)
	if err != nil {
		return err
	}

	now := time.Now()
	for _, tenantID := range tenantIDs {
		tenantCtx := pkgctx.WithTenantID(ctx, tenantID)
		cfg, err := s.rouletteRepo.GetConfig(tenantCtx, tenantID)
		if err != nil || cfg == nil || !cfg.Enabled {
			continue
		}

		for _, tier := range cfg.SLATiers {
			cutoff := now.Add(-time.Duration(tier.TimeLimitMin) * time.Minute)

			// Find expired leads for this tier that haven't exhausted retries
			leads, err := s.leadRepo.ListForSLARedirect(tenantCtx, tenantID, []string{string(lead.LeadStatusPendingAcceptance)}, tier.ID, tier.MaxRetries, cutoff, 50)
			if err != nil {
				logger.Error("Error finding SLA violations", "tenant_id", tenantID, "error", err.Error())
				continue
			}

			for _, l := range leads {
				l.RouletteRetries++

				if l.RouletteRetries >= tier.MaxRetries {
					// Max retries reached, trigger escalation
					l.Status = lead.LeadStatusNew
					l.AssignedBrokerID = ""
					l.ExpiresAt = time.Time{}
					_ = s.leadRepo.Update(tenantCtx, l)

					s.triggerEscalation(tenantCtx, l, cfg)
				} else {
					// Not max retries, unassign and send back to roulette
					if tier.Actions.AutoPauseBroker {
						// Logic to pause broker would go here
					}

					l.AssignedBrokerID = ""
					l.Status = lead.LeadStatusNew
					l.ExpiresAt = time.Time{}
					_ = s.leadRepo.Update(tenantCtx, l)

					// Trigger re-assignment via event
					if s.eventBus != nil {
						_ = s.eventBus.Publish(tenantCtx, LeadCreatedEvent{
							LeadID:   l.ID,
							TenantID: l.TenantID,
						})
					}
				}
			}
		}
	}
	return nil
}

func (s *LeadSLAService) triggerEscalation(ctx context.Context, l *lead.Lead, cfg *lead.RouletteConfig) {
	if s.eventBus == nil || len(cfg.Escalation) == 0 {
		return
	}

	// Just triggering the first step for now
	step := cfg.Escalation[0]

	_ = s.eventBus.Publish(ctx, LeadEscalatedEvent{
		LeadID:   l.ID,
		TenantID: l.TenantID,
		Action:   step.Action,
	})
}

type LeadEscalatedEvent struct {
	LeadID   string `json:"lead_id"`
	TenantID string `json:"tenant_id"`
	Action   string `json:"action"`
}

func (e LeadEscalatedEvent) EventID() string      { return e.LeadID }
func (e LeadEscalatedEvent) Name() string         { return "lead.escalated" }
func (e LeadEscalatedEvent) Payload() interface{} { return e }
