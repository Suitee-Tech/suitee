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

// FirstContactSLAMinutes — janela do SLA de primeiro contato (Issue
// #427). Default 60min (1h). Var em vez de const para tests poderem
// encurtar; também customizável via LEAD_FIRST_CONTACT_SLA_MINUTES
// no ambiente (lido em main.go do toca-crm).
var FirstContactSLAMinutes = 60

// FirstContactSLABatchLimit — quantos leads o worker processa por
// tick. Limit defensivo: se acumula muito atraso (deploy quebrado por
// 1 dia, p.ex.), processa em batches para não saturar event bus.
var FirstContactSLABatchLimit = int64(50)

type LeadSLAService struct {
	leadRepo     lead.Repository
	rouletteRepo lead.RouletteRepository
	brokerRepo   broker.Repository
	eventBus     events.EventBus
	auditRepo    lead.RouletteAuditRepository
	historyRepo  lead.RouletteHistoryRepository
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

// WithHistoryRepo attaches the optional RouletteHistoryRepository so SLA
// expirations and escalations record accurate redirection entries instead of
// leaving the distribution log appearing accepted.
func (s *LeadSLAService) WithHistoryRepo(h lead.RouletteHistoryRepository) *LeadSLAService {
	s.historyRepo = h
	return s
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
			if tier.TimeLimitMin <= 0 {
				continue
			}
			cutoff := now.Add(-time.Duration(tier.TimeLimitMin) * time.Minute)

			// Paginate beyond 50 rows so long-tier leads behind shorter-tier leads
			// in earlier pages do not suffer starvation.
			const slaPageSize int64 = 50
			type slaRedirectPager interface {
				ListForSLARedirectPage(ctx context.Context, tenantID string, statuses []string, maxRetries int, cutoff time.Time, limit, offset int64) ([]*lead.Lead, error)
			}
			pager, hasPager := s.leadRepo.(slaRedirectPager)
			offset := int64(0)
			var leads []*lead.Lead
			for page := 0; page < 20; page++ {
				var (
					batch []*lead.Lead
					berr  error
				)
				if hasPager {
					batch, berr = pager.ListForSLARedirectPage(tenantCtx, tenantID, []string{string(lead.LeadStatusPendingAcceptance)}, tier.MaxRetries, cutoff, slaPageSize, offset)
				} else {
					batch, berr = s.leadRepo.ListForSLARedirect(tenantCtx, tenantID, []string{string(lead.LeadStatusPendingAcceptance)}, tier.MaxRetries, cutoff, slaPageSize)
				}
				if berr != nil {
					logger.Error("Error finding SLA violations", "tenant_id", tenantID, "error", berr.Error())
					leads = nil
					break
				}
				leads = append(leads, batch...)
				if !hasPager || int64(len(batch)) < slaPageSize {
					break
				}
				offset += slaPageSize
			}
			if len(leads) == 0 {
				continue
			}

			for _, l := range leads {
				// Enforce the lead's own matched SLA tier and ExpiresAt deadline so shorter
				// tiers (e.g., 1m VIP) never prematurely expire leads governed by longer tiers.
				if matched := matchSLATier(l, cfg.SLATiers); matched != nil && (matched.ID != tier.ID || matched.TimeLimitMin != tier.TimeLimitMin) {
					continue
				}
				if !l.ExpiresAt.IsZero() && l.ExpiresAt.After(now) {
					continue
				}
				expected := &lead.LeadExpectedVersion{
					UpdatedSeq: &l.UpdatedSeq,
					UpdatedAt:  &l.UpdatedAt,
				}
				nextRetries := l.RouletteRetries + 1
				previousBroker := l.AssignedBrokerID

				if nextRetries >= tier.MaxRetries {
					// Max retries reached, trigger escalation (CAS prevents overwriting concurrent broker acceptance).
					patched, ok, err := s.leadRepo.Patch(tenantCtx, l.ID, l.TenantID, expected, map[string]interface{}{
						"RouletteRetries":  nextRetries,
						"Status":           lead.LeadStatusNew,
						"AssignedBrokerID": "",
						"ExpiresAt":        time.Time{},
					})
					if err != nil {
						logger.Warn("sla.escalate update failed",
							"tenant_id", tenantID, "lead_id", l.ID, "error", err.Error())
						continue
					}
					if !ok {
						continue
					}
					l.RouletteRetries = nextRetries
					l.Status = lead.LeadStatusNew
					l.AssignedBrokerID = ""
					l.ExpiresAt = time.Time{}
					if patched != nil {
						l.UpdatedSeq = patched.UpdatedSeq
						l.UpdatedAt = patched.UpdatedAt
					}

					if s.historyRepo != nil {
						_ = s.historyRepo.Create(tenantCtx, &lead.RouletteHistory{
							ID:           uuid.New().String(),
							TenantID:     tenantID,
							LeadID:       l.ID,
							FromBrokerID: previousBroker,
							Stage:        string(lead.LeadStatusPendingAcceptance),
							Method:       "sla",
							Reason:       "sla:escalated",
							CreatedAt:    time.Now(),
						})
					}

					s.triggerEscalation(tenantCtx, l, cfg)
				} else {
					// Not max retries: unassign via CAS BEFORE auto-pausing broker so a concurrent accept wins cleanly.
					patched, ok, err := s.leadRepo.Patch(tenantCtx, l.ID, l.TenantID, expected, map[string]interface{}{
						"RouletteRetries":  nextRetries,
						"Status":           lead.LeadStatusNew,
						"AssignedBrokerID": "",
						"ExpiresAt":        time.Time{},
					})
					if err != nil {
						logger.Warn("sla.redirect update failed",
							"tenant_id", tenantID, "lead_id", l.ID, "error", err.Error())
						continue
					}
					if !ok {
						continue
					}
					l.RouletteRetries = nextRetries
					l.AssignedBrokerID = ""
					l.Status = lead.LeadStatusNew
					l.ExpiresAt = time.Time{}
					if patched != nil {
						l.UpdatedSeq = patched.UpdatedSeq
						l.UpdatedAt = patched.UpdatedAt
					}

					if tier.Actions.AutoPauseBroker {
						if s.brokerRepo != nil && previousBroker != "" {
							// Wave P1.7 — pausa com cooldown. Cooldown vem do tier
							// (em minutos); zero/negativo cai no default do
							// domínio (4h) para evitar pausa indefinida.
							cooldown := time.Duration(tier.Actions.AutoPauseCooldownMin) * time.Minute
							if cooldown <= 0 {
								cooldown = broker.DefaultBrokerPauseCooldown
							}
							pausedUntil := time.Now().Add(cooldown)
							if pausedOK, _ := s.brokerRepo.SetPausedUntil(tenantCtx, previousBroker, tenantID, true, &pausedUntil); pausedOK {
								if s.auditRepo != nil {
									_ = s.auditRepo.Create(tenantCtx, &lead.RouletteAuditEntry{
										ID:       uuid.New().String(),
										TenantID: tenantID,
										ActorID:  "system",
										Action:   "broker.paused",
										TargetID: previousBroker,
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

					metrics.IncRouletteSLAAction(tenantID, "redirect")
					if s.historyRepo != nil {
						_ = s.historyRepo.Create(tenantCtx, &lead.RouletteHistory{
							ID:           uuid.New().String(),
							TenantID:     tenantID,
							LeadID:       l.ID,
							FromBrokerID: previousBroker,
							Stage:        string(lead.LeadStatusPendingAcceptance),
							Method:       "sla",
							Reason:       "sla:expired",
							CreatedAt:    time.Now(),
						})
					}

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

	expected := &lead.LeadExpectedVersion{
		UpdatedSeq: &l.UpdatedSeq,
		UpdatedAt:  &l.UpdatedAt,
	}

	// Already at or above the cap → mark the lead as LOST and stop escalating.
	if l.EscalationLevel >= maxEscalations {
		patched, ok, err := s.leadRepo.Patch(ctx, l.ID, l.TenantID, expected, map[string]interface{}{
			"Status": lead.LeadStatusLost,
		})
		if err != nil {
			logger.Warn("sla.escalation_cap update failed",
				"tenant_id", l.TenantID, "lead_id", l.ID, "error", err.Error())
			return
		}
		if !ok {
			return
		}
		l.Status = lead.LeadStatusLost
		if patched != nil {
			l.UpdatedSeq = patched.UpdatedSeq
			l.UpdatedAt = patched.UpdatedAt
		}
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
	nextLevel := previousLevel + 1
	patched, ok, err := s.leadRepo.Patch(ctx, l.ID, l.TenantID, expected, map[string]interface{}{
		"EscalationLevel": nextLevel,
	})
	if err != nil {
		logger.Warn("sla.escalate level update failed",
			"tenant_id", l.TenantID, "lead_id", l.ID, "error", err.Error())
		return
	}
	if !ok {
		return
	}
	l.EscalationLevel = nextLevel
	if patched != nil {
		l.UpdatedSeq = patched.UpdatedSeq
		l.UpdatedAt = patched.UpdatedAt
	}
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

// ──────────────────── #427 First Contact SLA ────────────────────

// LeadFirstContactSLAViolatedEvent — disparado pelo worker quando um
// lead atravessa o limite de 1h sem primeiro contato. Consumer no
// toca-comm notifica gestor + corretor responsável via in-app + email
// + (se configurado) WhatsApp.
//
// Idempotência: marca first_contact_sla_violated_at no lead antes de
// publicar; reentries do worker não disparam o evento de novo.
type LeadFirstContactSLAViolatedEvent struct {
	LeadID           string `json:"lead_id"`
	TenantID         string `json:"tenant_id"`
	AssignedBrokerID string `json:"assigned_broker_id,omitempty"`
	AssignedAt       string `json:"assigned_at"` // RFC3339
	ViolatedAt       string `json:"violated_at"` // RFC3339
	MinutesOverdue   int    `json:"minutes_overdue"`
	SLAMinutes       int    `json:"sla_minutes"`
}

func (e LeadFirstContactSLAViolatedEvent) EventID() string { return e.LeadID + ":fc_sla" }
func (e LeadFirstContactSLAViolatedEvent) Name() string {
	return "lead.first_contact_sla_violated"
}
func (e LeadFirstContactSLAViolatedEvent) Payload() interface{} { return e }

// CheckFirstContactSLAViolations — varre todos os tenants enabled e
// detecta leads que cruzaram o SLA de primeiro contato. Marca cada
// lead violador como notificado (first_contact_sla_violated_at) e
// publica evento. Chamado pelo worker a cada SLAWorkerInterval.
//
// Designed para ser independente do CheckSLAViolations existente —
// roda em paralelo no mesmo tick. Se o evento falhar de publicar,
// loga warn mas continua (audit + log estruturado servem de fallback).
func (s *LeadSLAService) CheckFirstContactSLAViolations(ctx context.Context) error {
	tenantIDs, err := s.rouletteRepo.ListEnabledTenantIDs(ctx)
	if err != nil {
		return err
	}

	cutoff := time.Now().Add(-time.Duration(FirstContactSLAMinutes) * time.Minute)
	for _, tenantID := range tenantIDs {
		tenantCtx := pkgctx.WithTenantID(ctx, tenantID)
		leads, err := s.leadRepo.ListFirstContactSLABreaches(tenantCtx, tenantID, cutoff, FirstContactSLABatchLimit)
		if err != nil {
			logger.Error("sla.first_contact list failed", "tenant_id", tenantID, "error", err.Error())
			continue
		}
		for _, l := range leads {
			// Defesa em profundidade: o filtro primário vive na query
			// ListFirstContactSLABreaches. Guardamos aqui também — um lead
			// já notificado (FirstContactSLAViolatedAt setado) ou nunca
			// atribuído (AssignedAt zero) jamais re-dispara o evento, mesmo
			// que a query regrida. Sem isto, #427 reabre a enxurrada de
			// notificações repetidas com horas de atraso infladas.
			if l.FirstContactSLAViolatedAt != nil || l.AssignedAt.IsZero() {
				continue
			}
			now := time.Now()
			expected := &lead.LeadExpectedVersion{
				UpdatedSeq: &l.UpdatedSeq,
				UpdatedAt:  &l.UpdatedAt,
			}
			patched, ok, err := s.leadRepo.Patch(tenantCtx, l.ID, l.TenantID, expected, map[string]interface{}{
				"FirstContactSLAViolatedAt": &now,
			})
			if err != nil {
				logger.Warn("sla.first_contact update failed",
					"tenant_id", tenantID, "lead_id", l.ID, "error", err.Error())
				continue
			}
			if !ok {
				continue
			}
			l.FirstContactSLAViolatedAt = &now
			if patched != nil {
				l.UpdatedSeq = patched.UpdatedSeq
				l.UpdatedAt = patched.UpdatedAt
			}

			minutesOverdue := int(now.Sub(l.AssignedAt).Minutes()) - FirstContactSLAMinutes
			if minutesOverdue < 0 {
				minutesOverdue = 0
			}
			evt := LeadFirstContactSLAViolatedEvent{
				LeadID:           l.ID,
				TenantID:         l.TenantID,
				AssignedBrokerID: l.AssignedBrokerID,
				AssignedAt:       l.AssignedAt.UTC().Format(time.RFC3339),
				ViolatedAt:       now.UTC().Format(time.RFC3339),
				MinutesOverdue:   minutesOverdue,
				SLAMinutes:       FirstContactSLAMinutes,
			}
			metrics.IncRouletteSLAAction(tenantID, "first_contact_violated")
			if s.eventBus != nil {
				if err := s.eventBus.PublishReliable(tenantCtx, evt); err != nil {
					logger.Warn("sla.first_contact publish failed",
						"event", evt.Name(),
						"tenant_id", l.TenantID,
						"lead_id", l.ID,
						"error", err.Error())
				}
			}
			if s.auditRepo != nil {
				_ = s.auditRepo.Create(tenantCtx, &lead.RouletteAuditEntry{
					ID:       uuid.New().String(),
					TenantID: tenantID,
					ActorID:  "system",
					Action:   "lead.first_contact_sla_violated",
					TargetID: l.ID,
					Diff: map[string]interface{}{
						"sla_minutes":     FirstContactSLAMinutes,
						"minutes_overdue": minutesOverdue,
						"broker_id":       l.AssignedBrokerID,
					},
					CreatedAt: now,
				})
			}
		}
	}
	return nil
}

// RunFirstContactSLAWorker — goroutine paralela ao RunSLAWorker, com
// o mesmo tick. Mantemos separadas as duas verificações (timer da
// roleta vs. SLA primeiro contato) porque o SLA da roleta filtra por
// status PENDING_ACCEPTANCE e tier-aware, enquanto o primeiro contato
// é global e baseado em assigned_at.
func (s *LeadSLAService) RunFirstContactSLAWorker(ctx context.Context) {
	ticker := time.NewTicker(SLAWorkerInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if err := s.CheckFirstContactSLAViolations(ctx); err != nil && !errors.Is(err, context.Canceled) {
				logger.Error("sla.first_contact_check failed", "error", err.Error())
			}
		}
	}
}
