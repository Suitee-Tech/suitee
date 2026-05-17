package service

import (
	"context"
	"log"
	"time"

	"github.com/google/uuid"
	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/toca-crm/internal/domain/broker"
	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
)

type LeadSLAService struct {
	leadRepo     lead.Repository
	rouletteRepo lead.RouletteRepository
	brokerRepo   broker.Repository
	eventBus     events.EventBus
	auditRepo    lead.RouletteAuditRepository
}

func NewLeadSLAService(lRepo lead.Repository, rRepo lead.RouletteRepository, bRepo broker.Repository, eBus events.EventBus, aRepo lead.RouletteAuditRepository) *LeadSLAService {
	return &LeadSLAService{
		leadRepo:     lRepo,
		rouletteRepo: rRepo,
		brokerRepo:   bRepo,
		eventBus:     eBus,
		auditRepo:    aRepo,
	}
}

func (s *LeadSLAService) RunSLAWorker() {
	ticker := time.NewTicker(1 * time.Minute)
	for range ticker.C {
		_ = s.CheckSLAViolations(context.Background())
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
						if s.brokerRepo != nil && l.AssignedBrokerID != "" {
							if ok, _ := s.brokerRepo.SetPaused(tenantCtx, l.AssignedBrokerID, tenantID, true); ok {
								if s.auditRepo != nil {
									_ = s.auditRepo.Create(tenantCtx, &lead.RouletteAuditEntry{
										ID:        uuid.New().String(),
										TenantID:  tenantID,
										ActorID:   "system",
										Action:    "broker.paused",
										TargetID:  l.AssignedBrokerID,
										Diff:      map[string]interface{}{"reason": "sla_violation", "lead_id": l.ID},
										CreatedAt: time.Now(),
									})
								}
							}
						}
					}

					l.AssignedBrokerID = ""
					l.Status = lead.LeadStatusNew
					l.ExpiresAt = time.Time{}
					_ = s.leadRepo.Update(tenantCtx, l)

					// Trigger re-assignment via event
					if s.eventBus != nil {
						evt := LeadCreatedEvent{
							LeadID:   l.ID,
							TenantID: l.TenantID,
						}
						if err := s.eventBus.PublishReliable(tenantCtx, evt); err != nil {
							log.Printf("WARN: failed to enqueue lead.created (sla re-assignment) for lead=%s: %v", l.ID, err)
						}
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

	maxEscalations := cfg.MaxEscalations
	if maxEscalations <= 0 {
		maxEscalations = lead.DefaultMaxEscalations
	}

	// Already at or above the cap → mark the lead as LOST and stop escalating.
	if l.EscalationLevel >= maxEscalations {
		l.Status = lead.LeadStatusLost
		_ = s.leadRepo.Update(ctx, l)
		if s.auditRepo != nil {
			_ = s.auditRepo.Create(ctx, &lead.RouletteAuditEntry{
				ID:        uuid.New().String(),
				TenantID:  l.TenantID,
				ActorID:   "system",
				Action:    "lead.escalation_capped",
				TargetID:  l.ID,
				Diff:      map[string]interface{}{"level": l.EscalationLevel, "max": maxEscalations},
				CreatedAt: time.Now(),
			})
		}
		return
	}

	previousLevel := l.EscalationLevel
	step := cfg.Escalation[previousLevel%len(cfg.Escalation)]
	l.EscalationLevel = previousLevel + 1
	_ = s.leadRepo.Update(ctx, l)

	evt := LeadEscalatedEvent{
		LeadID:        l.ID,
		TenantID:      l.TenantID,
		Action:        step.Action,
		Level:         l.EscalationLevel,
		PreviousLevel: previousLevel,
		StepLabel:     step.Label,
		StepID:        step.ID,
	}
	if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
		log.Printf("WARN: failed to enqueue lead.escalated event for lead=%s: %v", l.ID, err)
	}

	if s.auditRepo != nil {
		_ = s.auditRepo.Create(ctx, &lead.RouletteAuditEntry{
			ID:       uuid.New().String(),
			TenantID: l.TenantID,
			ActorID:  "system",
			Action:   "lead.escalated",
			TargetID: l.ID,
			Diff: map[string]interface{}{
				"previous_level": previousLevel,
				"level":          l.EscalationLevel,
				"step_id":        step.ID,
				"step_label":     step.Label,
				"action":         step.Action,
			},
			CreatedAt: time.Now(),
		})
	}
}

type LeadEscalatedEvent struct {
	LeadID        string `json:"lead_id"`
	TenantID      string `json:"tenant_id"`
	Action        string `json:"action"`
	Level         int    `json:"level"`
	PreviousLevel int    `json:"previous_level"`
	StepLabel     string `json:"step_label"`
	StepID        string `json:"step_id,omitempty"`
}

func (e LeadEscalatedEvent) EventID() string      { return e.LeadID }
func (e LeadEscalatedEvent) Name() string         { return "lead.escalated" }
func (e LeadEscalatedEvent) Payload() interface{} { return e }
