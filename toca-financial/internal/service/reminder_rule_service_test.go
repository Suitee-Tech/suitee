package service

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/reminder_rule"
)

type fakeRuleRepo struct {
	rules []*reminder_rule.ReminderRule
}

func (f *fakeRuleRepo) Create(_ context.Context, _ *reminder_rule.ReminderRule) error { return nil }
func (f *fakeRuleRepo) GetByID(_ context.Context, _, _ string) (*reminder_rule.ReminderRule, error) {
	return nil, nil
}
func (f *fakeRuleRepo) ListByTenant(_ context.Context, _ string) ([]*reminder_rule.ReminderRule, error) {
	return f.rules, nil
}
func (f *fakeRuleRepo) ListEnabled(_ context.Context, _ string) ([]*reminder_rule.ReminderRule, error) {
	out := make([]*reminder_rule.ReminderRule, 0)
	for _, r := range f.rules {
		if r.Enabled {
			out = append(out, r)
		}
	}
	return out, nil
}
func (f *fakeRuleRepo) Update(_ context.Context, _ *reminder_rule.ReminderRule) error { return nil }
func (f *fakeRuleRepo) Delete(_ context.Context, _, _ string) error                    { return nil }
func (f *fakeRuleRepo) ListDistinctTenantIDs(_ context.Context) ([]string, error)      { return nil, nil }

type stubNotifier struct {
	calls       []string
	lastOptions NotifyOptions
	err         error
}

func (s *stubNotifier) NotifyWithOptions(_ context.Context, _, chargeID string, opts NotifyOptions) (*NotifyResult, error) {
	s.calls = append(s.calls, chargeID)
	s.lastOptions = opts
	if s.err != nil {
		return nil, s.err
	}
	return &NotifyResult{ChargeID: chargeID, Channels: []string{"email"}}, nil
}

func makeChargeDue(t *testing.T, id string, due time.Time, status charge.Status) *charge.Charge {
	t.Helper()
	c, err := charge.New("c-1", "p-1", "o-1", "prop-1", "t-1", charge.TypeRent, "Aluguel", "2026-05", 1500, due)
	if err != nil {
		t.Fatalf("charge.New: %v", err)
	}
	c.ID = id
	c.Status = status
	return c
}

func TestEvaluateAndDispatch_firesMatchingRules(t *testing.T) {
	due := time.Date(2026, 5, 20, 0, 0, 0, 0, time.UTC)
	chRepo := &mockChargeRepo{
		charges: []*charge.Charge{makeChargeDue(t, "ch-1", due, charge.StatusPending)},
		total:   1,
	}
	r3before, _ := reminder_rule.New("t-1", "3 dias antes", reminder_rule.TriggerBeforeDue, 3, []reminder_rule.Channel{reminder_rule.ChannelEmail}, "msg")
	r3before.Enabled = true
	rules := &fakeRuleRepo{rules: []*reminder_rule.ReminderRule{r3before}}
	svc := NewReminderRuleService(rules, chRepo)
	notifier := &stubNotifier{}
	svc.SetChargeService(notifier)

	res, err := svc.EvaluateAndDispatch(context.Background(), "t-1", time.Date(2026, 5, 17, 12, 0, 0, 0, time.UTC))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if res.NotifiesSent != 1 {
		t.Fatalf("expected 1 notify sent, got %+v", res)
	}
	if len(notifier.calls) != 1 || notifier.calls[0] != "ch-1" {
		t.Fatalf("unexpected calls: %v", notifier.calls)
	}
	// Confirm the rule's template, SentBy and SentByLabel flowed through.
	if notifier.lastOptions.Template != "msg" {
		t.Errorf("expected rule template forwarded, got %q", notifier.lastOptions.Template)
	}
	if notifier.lastOptions.SentBy != "rule:"+r3before.ID {
		t.Errorf("expected SentBy=rule:%s, got %q", r3before.ID, notifier.lastOptions.SentBy)
	}
	if notifier.lastOptions.SentByLabel != "Régua: 3 dias antes" {
		t.Errorf("expected SentByLabel=Régua: 3 dias antes, got %q", notifier.lastOptions.SentByLabel)
	}
	if len(notifier.lastOptions.Channels) != 1 || notifier.lastOptions.Channels[0] != "email" {
		t.Errorf("expected channels=[email] from rule, got %v", notifier.lastOptions.Channels)
	}
}

func TestEvaluateAndDispatch_skipsAlreadyRemindedToday(t *testing.T) {
	due := time.Date(2026, 5, 20, 0, 0, 0, 0, time.UTC)
	c := makeChargeDue(t, "ch-1", due, charge.StatusPending)
	// Today's reminder already recorded — engine should skip on the same day.
	c.RemindersSent = []charge.ReminderEntry{{SentAt: time.Date(2026, 5, 17, 9, 0, 0, 0, time.UTC), Channels: []string{"email"}}}
	chRepo := &mockChargeRepo{charges: []*charge.Charge{c}, total: 1}

	r, _ := reminder_rule.New("t-1", "3 dias antes", reminder_rule.TriggerBeforeDue, 3, []reminder_rule.Channel{reminder_rule.ChannelEmail}, "msg")
	r.Enabled = true
	svc := NewReminderRuleService(&fakeRuleRepo{rules: []*reminder_rule.ReminderRule{r}}, chRepo)
	notifier := &stubNotifier{}
	svc.SetChargeService(notifier)

	res, err := svc.EvaluateAndDispatch(context.Background(), "t-1", time.Date(2026, 5, 17, 12, 0, 0, 0, time.UTC))
	if err != nil {
		t.Fatal(err)
	}
	if res.NotifiesSent != 0 || res.NotifySkipped != 1 {
		t.Fatalf("expected 0 sent / 1 skipped, got %+v", res)
	}
	if len(notifier.calls) != 0 {
		t.Fatalf("expected no notify calls, got %v", notifier.calls)
	}
}

func TestEvaluateAndDispatch_ignoresPaidCharges(t *testing.T) {
	due := time.Date(2026, 5, 20, 0, 0, 0, 0, time.UTC)
	chRepo := &mockChargeRepo{
		charges: []*charge.Charge{makeChargeDue(t, "ch-1", due, charge.StatusPaid)},
		total:   1,
	}
	r, _ := reminder_rule.New("t-1", "3 dias antes", reminder_rule.TriggerBeforeDue, 3, []reminder_rule.Channel{reminder_rule.ChannelEmail}, "msg")
	r.Enabled = true
	svc := NewReminderRuleService(&fakeRuleRepo{rules: []*reminder_rule.ReminderRule{r}}, chRepo)
	notifier := &stubNotifier{}
	svc.SetChargeService(notifier)

	res, err := svc.EvaluateAndDispatch(context.Background(), "t-1", time.Date(2026, 5, 17, 12, 0, 0, 0, time.UTC))
	if err != nil {
		t.Fatal(err)
	}
	if res.NotifiesSent != 0 || len(notifier.calls) != 0 {
		t.Fatalf("paid charge should be ignored, got %+v calls=%v", res, notifier.calls)
	}
}

func TestEvaluateAndDispatch_capturesNotifyErrors(t *testing.T) {
	due := time.Date(2026, 5, 20, 0, 0, 0, 0, time.UTC)
	chRepo := &mockChargeRepo{
		charges: []*charge.Charge{makeChargeDue(t, "ch-1", due, charge.StatusPending)},
		total:   1,
	}
	r, _ := reminder_rule.New("t-1", "no dia", reminder_rule.TriggerOnDue, 0, []reminder_rule.Channel{reminder_rule.ChannelEmail}, "msg")
	r.Enabled = true
	svc := NewReminderRuleService(&fakeRuleRepo{rules: []*reminder_rule.ReminderRule{r}}, chRepo)
	notifier := &stubNotifier{err: errors.New("upstream timeout")}
	svc.SetChargeService(notifier)

	res, err := svc.EvaluateAndDispatch(context.Background(), "t-1", due)
	if err != nil {
		t.Fatal(err)
	}
	if res.NotifiesSent != 0 {
		t.Fatalf("expected no successful sends, got %+v", res)
	}
	if len(res.Errors) != 1 {
		t.Fatalf("expected 1 error recorded, got %v", res.Errors)
	}
}

func TestEvaluateAndDispatch_requiresChargeService(t *testing.T) {
	svc := NewReminderRuleService(&fakeRuleRepo{}, &mockChargeRepo{})
	if _, err := svc.EvaluateAndDispatch(context.Background(), "t-1", time.Now()); err == nil {
		t.Fatal("expected error when chargeSvc is nil")
	}
}
