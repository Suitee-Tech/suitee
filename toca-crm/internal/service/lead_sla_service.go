package service

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/metrics"
	"github.com/oginoino/toca/toca-crm/internal/domain/broker"
	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
)

// SLAWorkerInterval is how often the SLA worker scans for violations.
// Exposed as a var (not const) so tests can shorten it.
var SLAWorkerInterval = 1 * time.Minute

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

// RunSLAWorker scans for SLA violations every SLAWorkerInterval and
// triggers escalation/redirect actions. The goroutine exits cleanly when
// ctx is cancelled — the caller is responsible for cancelling on shutdown.
//
// Pre-Wave-P0 this function used context.Background() and a ticker that
// was never stopped, which leaked goroutines on graceful restart and
// silenced every error from CheckSLAViolations. Both are fixed here.
func (s *LeadSLAService) RunSLAWorker(ctx context.Context) {
	ticker := time.NewTicker(SLAWorkerInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if err := s.CheckSLAViolations(ctx); err != nil && !errors.Is(err, context.Canceled) {
				logger.Error("sla.check_violations failed", "error", err.Error())
			}
		}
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
			leads, err := s.leadRepo.ListForSLARedirect(tenantCtx, tenantID, []string{string(lead.LeadStatusPendingAcceptance)}, tier.MaxRetries, cutoff, 50)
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
							// Wave P1.7 — pausa com cooldown. Cooldown vem do tier
							// (em minutos); zero/negativo cai no default do
							// domínio (4h) para evitar pausa indefinida.
							cooldown := time.Duration(tier.Actions.AutoPauseCooldownMin) * time.Minute
							if cooldown <= 0 {
								cooldown = broker.DefaultBrokerPauseCooldown
							}
							pausedUntil := time.Now().Add(cooldown)
							if ok, _ := s.brokerRepo.SetPausedUntil(tenantCtx, l.AssignedBrokerID, tenantID, true, &pausedUntil); ok {
								if s.auditRepo != nil {
									_ = s.auditRepo.Create(tenantCtx, &lead.RouletteAuditEntry{
										ID:       uuid.New().String(),
										TenantID: tenantID,
										ActorID:  "system",
										Action:   "broker.paused",
										TargetID: l.AssignedBrokerID,
										Diff: map[string]interface{}{
											"reason":       "sla_violation",
											"lead_id":      l.ID,
											"paused_until": pausedUntil.UTC().Format(time.RFC3339),
											"cooldown_min": int(cooldown / time.Minute),
										},
										CreatedAt: time.Now(),
									})
								}
								metrics.IncRouletteSLAAction(tenantID, "broker_paused")
							}
						}
					}

					l.AssignedBrokerID = ""
					l.Status = lead.LeadStatusNew
					l.ExpiresAt = time.Time{}
					_ = s.leadRepo.Update(tenantCtx, l)
					metrics.IncRouletteSLAAction(tenantID, "redirect")

					// Trigger re-assignment via event
					if s.eventBus != nil {
						evt := LeadCreatedEvent{
							LeadID:   l.ID,
							TenantID: l.TenantID,
						}
						if err := s.eventBus.PublishReliable(tenantCtx, evt); err != nil {
							logger.Warn("sla.reassign publish failed",
								"event", evt.Name(),
								"tenant_id", l.TenantID,
								"lead_id", l.ID,
								"broker_id", l.AssignedBrokerID,
								"error", err.Error(),
							)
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
		metrics.IncRouletteSLAAction(l.TenantID, "lost_capped")
		return
	}

	previousLevel := l.EscalationLevel
	step := cfg.Escalation[previousLevel%len(cfg.Escalation)]
	l.EscalationLevel = previousLevel + 1
	_ = s.leadRepo.Update(ctx, l)
	metrics.IncRouletteSLAAction(l.TenantID, "escalate")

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
		logger.Warn("sla.escalate publish failed",
			"event", evt.Name(),
			"tenant_id", l.TenantID,
			"lead_id", l.ID,
			"step_id", step.ID,
			"level", l.EscalationLevel,
			"error", err.Error(),
		)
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
