package service

import (
	"context"
	"errors"
	"fmt"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/reminder_rule"
)

type ReminderRuleService struct {
	repo       reminder_rule.Repository
	chargeRepo charge.RepositoryInterface
	chargeSvc  reminderRuleNotifier
	// Scheduler state. The engine ticks once per day by default; sleeping
	// 24h is fine because reminders are calendar-aligned, not minute-aligned.
	interval time.Duration
	stopCh   chan struct{}
	mu       sync.Mutex
	running  bool
}

// reminderRuleNotifier is the narrow surface of ChargeService we need at
// evaluation time. Defining it locally avoids a hard dependency on the
// concrete service type in tests. The engine uses NotifyWithOptions so it
// can pass the rule's template + SentBy attribution.
type reminderRuleNotifier interface {
	NotifyWithOptions(ctx context.Context, tenantID, chargeID string, opts NotifyOptions) (*NotifyResult, error)
}

func NewReminderRuleService(repo reminder_rule.Repository, chargeRepo charge.RepositoryInterface) *ReminderRuleService {
	return &ReminderRuleService{
		repo:       repo,
		chargeRepo: chargeRepo,
		interval:   24 * time.Hour,
		stopCh:     make(chan struct{}),
	}
}

// SetInterval overrides the tick cadence. Mainly used by tests and the
// optional REMINDER_ENGINE_INTERVAL env-var read in main.go.
func (s *ReminderRuleService) SetInterval(d time.Duration) {
	if d > 0 {
		s.interval = d
	}
}

// Start kicks off the daily evaluation loop. Idempotent: calling twice is
// a no-op. The first tick runs immediately so a freshly-deployed service
// doesn't wait 24h for the first dispatch.
func (s *ReminderRuleService) Start() {
	s.mu.Lock()
	if s.running {
		s.mu.Unlock()
		return
	}
	s.running = true
	s.mu.Unlock()

	go func() {
		log.Println("[Reminder Engine] started")
		s.tick()
		ticker := time.NewTicker(s.interval)
		defer ticker.Stop()
		for {
			select {
			case <-ticker.C:
				s.tick()
			case <-s.stopCh:
				log.Println("[Reminder Engine] stopped")
				return
			}
		}
	}()
}

func (s *ReminderRuleService) tick() {
	results := s.EvaluateAndDispatchAll(context.Background(), time.Now())
	totalSent, totalSkipped, totalErrors := 0, 0, 0
	for _, r := range results {
		totalSent += r.NotifiesSent
		totalSkipped += r.NotifySkipped
		totalErrors += len(r.Errors)
	}
	log.Printf("[Reminder Engine] tick complete: tenants=%d sent=%d skipped=%d errors=%d", len(results), totalSent, totalSkipped, totalErrors)
}

// Stop signals the ticker to exit. Safe to call multiple times.
func (s *ReminderRuleService) Stop() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.running {
		return
	}
	s.running = false
	close(s.stopCh)
	s.stopCh = make(chan struct{})
}

// SetChargeService wires the ChargeService used to dispatch reminders.
// Kept as a setter to avoid an init-time cycle (ChargeService → ChargeRepo
// → ReminderRuleService → ChargeService).
func (s *ReminderRuleService) SetChargeService(c reminderRuleNotifier) { s.chargeSvc = c }

// --------------------------- CRUD ----------------------------------------

type CreateRuleInput struct {
	Name        string
	Description string
	TriggerType reminder_rule.TriggerType
	OffsetDays  int
	Channels    []reminder_rule.Channel
	Template    string
	Enabled     *bool
}

func (s *ReminderRuleService) Create(ctx context.Context, tenantID string, in CreateRuleInput) (*reminder_rule.ReminderRule, error) {
	r, err := reminder_rule.New(tenantID, in.Name, in.TriggerType, in.OffsetDays, in.Channels, in.Template)
	if err != nil {
		return nil, err
	}
	r.Description = strings.TrimSpace(in.Description)
	if in.Enabled != nil {
		r.Enabled = *in.Enabled
	}
	if err := s.repo.Create(ctx, r); err != nil {
		return nil, err
	}
	return r, nil
}

type UpdateRuleInput struct {
	Name        *string
	Description *string
	TriggerType *reminder_rule.TriggerType
	OffsetDays  *int
	Channels    []reminder_rule.Channel // optional; len==0 means leave untouched
	Template    *string
	Enabled     *bool
}

func (s *ReminderRuleService) Update(ctx context.Context, tenantID, id string, in UpdateRuleInput) (*reminder_rule.ReminderRule, error) {
	r, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if r == nil {
		return nil, errors.New("reminder rule not found")
	}
	if in.Name != nil && strings.TrimSpace(*in.Name) != "" {
		r.Name = strings.TrimSpace(*in.Name)
	}
	if in.Description != nil {
		r.Description = strings.TrimSpace(*in.Description)
	}
	if in.TriggerType != nil {
		if err := reminder_rule.ValidateTrigger(*in.TriggerType); err != nil {
			return nil, err
		}
		r.TriggerType = *in.TriggerType
	}
	if in.OffsetDays != nil {
		if *in.OffsetDays < 0 {
			return nil, errors.New("offset_days cannot be negative")
		}
		r.OffsetDays = *in.OffsetDays
	}
	if len(in.Channels) > 0 {
		seen := make(map[reminder_rule.Channel]bool)
		out := make([]reminder_rule.Channel, 0, len(in.Channels))
		for _, c := range in.Channels {
			if err := reminder_rule.ValidateChannel(c); err != nil {
				return nil, err
			}
			if !seen[c] {
				seen[c] = true
				out = append(out, c)
			}
		}
		r.Channels = out
	}
	if in.Template != nil && strings.TrimSpace(*in.Template) != "" {
		r.Template = *in.Template
	}
	if in.Enabled != nil {
		r.Enabled = *in.Enabled
	}
	// Cross-field validation after mutations.
	if r.TriggerType == reminder_rule.TriggerOnDue && r.OffsetDays != 0 {
		return nil, errors.New("offset_days must be 0 when trigger_type is ON_DUE")
	}
	if (r.TriggerType == reminder_rule.TriggerBeforeDue || r.TriggerType == reminder_rule.TriggerAfterDue) && r.OffsetDays == 0 {
		return nil, errors.New("offset_days must be >= 1 when trigger_type is BEFORE_DUE or AFTER_DUE")
	}
	if err := s.repo.Update(ctx, r); err != nil {
		return nil, err
	}
	return r, nil
}

func (s *ReminderRuleService) ListByTenant(ctx context.Context, tenantID string) ([]*reminder_rule.ReminderRule, error) {
	return s.repo.ListByTenant(ctx, tenantID)
}

func (s *ReminderRuleService) GetByID(ctx context.Context, tenantID, id string) (*reminder_rule.ReminderRule, error) {
	return s.repo.GetByID(ctx, tenantID, id)
}

func (s *ReminderRuleService) Delete(ctx context.Context, tenantID, id string) error {
	return s.repo.Delete(ctx, tenantID, id)
}

// --------------------------- Evaluation ----------------------------------

// EvaluationResult is what the engine returns after one tenant's pass.
type EvaluationResult struct {
	TenantID      string   `json:"tenant_id"`
	RulesEvaluated int     `json:"rules_evaluated"`
	ChargesMatched int     `json:"charges_matched"`
	NotifiesSent   int     `json:"notifies_sent"`
	NotifySkipped  int     `json:"notify_skipped"`
	Errors         []string `json:"errors,omitempty"`
}

// EvaluateAndDispatch runs the rules for `tenantID` against `referenceDay`
// (typically the wall clock day at the moment the scheduler ticks). For
// each enabled rule it lists charges matching the rule's trigger date and
// fires a Notify via the wired ChargeService.
//
// We rely on the ChargeService's reminder audit (RemindersSent) to avoid
// emitting duplicates: callers can inspect the lastReminderAt on each
// charge and skip if it's the same day as today's evaluation. For v1 we
// keep this loose — the comm layer will eventually dedupe by content
// hash — but we DO de-dup at evaluation time to keep the daily cron idempotent
// within the same day.
func (s *ReminderRuleService) EvaluateAndDispatch(ctx context.Context, tenantID string, referenceDay time.Time) (*EvaluationResult, error) {
	if s.chargeSvc == nil {
		return nil, errors.New("charge service not wired into reminder engine")
	}
	rules, err := s.repo.ListEnabled(ctx, tenantID)
	if err != nil {
		return nil, fmt.Errorf("list enabled rules: %w", err)
	}
	result := &EvaluationResult{TenantID: tenantID, RulesEvaluated: len(rules)}

	if len(rules) == 0 {
		return result, nil
	}

	// Pull all non-paid, non-cancelled charges for the tenant. For very
	// large tenants this should switch to a per-rule date-range query, but
	// here we paginate via repo.Search if available; falling back to List
	// (1000 cap) covers typical sizes.
	openCharges, err := s.listOpenCharges(ctx, tenantID)
	if err != nil {
		return result, fmt.Errorf("list open charges: %w", err)
	}

	refDay := toDay(referenceDay)
	for _, rule := range rules {
		for _, c := range openCharges {
			if !rule.MatchesDueDate(refDay, c.DueDate) {
				continue
			}
			result.ChargesMatched++
			// Idempotency: skip if a reminder already went out today for this
			// charge regardless of which rule triggered it. Keeps the daily
			// tick safe to re-run.
			if alreadyRemindedOn(c, refDay) {
				result.NotifySkipped++
				continue
			}
			channels := make([]string, 0, len(rule.Channels))
			for _, ch := range rule.Channels {
				channels = append(channels, string(ch))
			}
			opts := NotifyOptions{
				Template:    rule.Template,
				SentBy:      "rule:" + rule.ID,
				SentByLabel: "Régua: " + rule.Name,
				Channels:    channels,
			}
			if _, err := s.chargeSvc.NotifyWithOptions(ctx, tenantID, c.ID, opts); err != nil {
				result.Errors = append(result.Errors, fmt.Sprintf("charge %s: %s", c.ID, err.Error()))
				continue
			}
			result.NotifiesSent++
		}
	}
	return result, nil
}

// EvaluateAndDispatchAll iterates over every tenant with enabled rules.
// Wired by the daily scheduler in main.go.
func (s *ReminderRuleService) EvaluateAndDispatchAll(ctx context.Context, referenceDay time.Time) []*EvaluationResult {
	tenants, err := s.repo.ListDistinctTenantIDs(ctx)
	if err != nil {
		log.Printf("[Reminder Engine] failed to list tenants: %v", err)
		return nil
	}
	out := make([]*EvaluationResult, 0, len(tenants))
	for _, tid := range tenants {
		res, err := s.EvaluateAndDispatch(ctx, tid, referenceDay)
		if err != nil {
			log.Printf("[Reminder Engine] tenant %s failed: %v", tid, err)
			continue
		}
		out = append(out, res)
	}
	return out
}

// --------------------------- Helpers -------------------------------------

func (s *ReminderRuleService) listOpenCharges(ctx context.Context, tenantID string) ([]*charge.Charge, error) {
	// "" status returns all; we then filter out paid/cancelled. For larger
	// tenants the repo could expose a "pending+overdue" status filter.
	items, _, err := s.chargeRepo.List(ctx, tenantID, "", "", "", 1000, 0)
	if err != nil {
		return nil, err
	}
	open := make([]*charge.Charge, 0, len(items))
	for _, c := range items {
		if c.Status == charge.StatusPaid || c.Status == charge.StatusCancelled {
			continue
		}
		open = append(open, c)
	}
	return open, nil
}

func alreadyRemindedOn(c *charge.Charge, day time.Time) bool {
	target := toDay(day)
	for _, r := range c.RemindersSent {
		if toDay(r.SentAt).Equal(target) {
			return true
		}
	}
	return false
}

func toDay(t time.Time) time.Time {
	return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, t.Location())
}
