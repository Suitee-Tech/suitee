package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strings"

	"github.com/oginoino/toca/toca-financial/internal/abacate"
	"github.com/oginoino/toca/toca-financial/internal/domain"
)

// Sentinel errors so the webhook handler can pick the right HTTP status.
var (
	ErrWebhookDuplicate = errors.New("abacate webhook already processed")
	ErrWebhookStorage   = errors.New("abacate webhook storage failure")
)

// AbacateWebhookEventRepository persists webhook deliveries for idempotency
// and replay.
type AbacateWebhookEventRepository interface {
	Insert(ctx context.Context, e *domain.AbacateWebhookEvent) (bool, error)
	MarkProcessed(ctx context.Context, eventID, procErr string) error
}

// ChargeWebhookResolver marks the charge behind an Abacate Pay checkout as
// paid. *ChargeService satisfies it.
type ChargeWebhookResolver interface {
	MarkPaidByCheckoutID(ctx context.Context, checkoutID, method string) (bool, error)
}

// WithdrawalWebhookResolver settles the withdrawal behind an Abacate Pay
// payout. *WithdrawalService satisfies it.
type WithdrawalWebhookResolver interface {
	SettleByPayout(ctx context.Context, externalID string, completed bool, receiptURL string, feeCents int64) (bool, error)
}

// SubscriptionWebhookResolver re-syncs platform subscription statuses when a
// subscription webhook arrives. *PlatformSubscriptionService satisfies it.
type SubscriptionWebhookResolver interface {
	SyncAll(ctx context.Context) (int, error)
}

// AbacateWebhookService stores and dispatches inbound Abacate Pay webhooks.
type AbacateWebhookService struct {
	events        AbacateWebhookEventRepository
	payments      *PaymentService
	charges       ChargeWebhookResolver
	withdrawals   WithdrawalWebhookResolver
	subscriptions SubscriptionWebhookResolver
	handlers      map[string]func(ctx context.Context, env *abacate.WebhookEnvelope) error
}

func NewAbacateWebhookService(events AbacateWebhookEventRepository, payments *PaymentService) *AbacateWebhookService {
	s := &AbacateWebhookService{events: events, payments: payments}
	s.handlers = map[string]func(context.Context, *abacate.WebhookEnvelope) error{
		abacate.EventBillingPaid:  s.handleBillingPaid,
		abacate.EventPayoutDone:   s.handlePayoutEvent,
		abacate.EventPayoutFailed: s.handlePayoutEvent,
	}
	return s
}

// SetChargeResolver wires charge-paid handling into the webhook dispatcher.
// Nil-safe: when unset, billing.paid only reconciles standalone payments.
func (s *AbacateWebhookService) SetChargeResolver(r ChargeWebhookResolver) {
	s.charges = r
}

// SetWithdrawalResolver wires payout settlement into the webhook dispatcher.
// Nil-safe: when unset, payout webhooks are acknowledged but not acted on.
func (s *AbacateWebhookService) SetWithdrawalResolver(r WithdrawalWebhookResolver) {
	s.withdrawals = r
}

// SetSubscriptionResolver wires platform-subscription sync into the webhook
// dispatcher. Nil-safe: when unset, subscription webhooks are only logged.
func (s *AbacateWebhookService) SetSubscriptionResolver(r SubscriptionWebhookResolver) {
	s.subscriptions = r
}

// Process persists the delivery (idempotent on event id) and dispatches it.
// Returns ErrWebhookDuplicate for a replay, ErrWebhookStorage when the delivery
// could not be persisted, or the dispatch error (the row is still stored with
// process_error set for replay).
func (s *AbacateWebhookService) Process(ctx context.Context, rawBody []byte, signature, sourceIP string) error {
	env, err := abacate.ParseWebhook(rawBody)
	if err != nil {
		return fmt.Errorf("parse webhook: %w", err)
	}
	if env.ID == "" {
		return errors.New("webhook missing event id")
	}

	inserted, err := s.events.Insert(ctx, &domain.AbacateWebhookEvent{
		EventID:    env.ID,
		EventType:  env.Event,
		APIVersion: env.APIVersion,
		DevMode:    env.DevMode,
		RawBody:    rawBody,
		Signature:  signature,
		SourceIP:   sourceIP,
	})
	if err != nil {
		return fmt.Errorf("%w: %v", ErrWebhookStorage, err)
	}
	if !inserted {
		slog.Info("abacate webhook already seen, skipping", "event_id", env.ID, "event", env.Event)
		return ErrWebhookDuplicate
	}

	handler, ok := s.handlers[env.Event]
	if !ok {
		// subscription.* events have no typed handler; treat any of them as a
		// signal to re-sync platform subscription statuses.
		if s.subscriptions != nil && strings.HasPrefix(env.Event, "subscription.") {
			if _, syncErr := s.subscriptions.SyncAll(ctx); syncErr != nil {
				slog.Error("abacate webhook: subscription sync failed", "event_id", env.ID, "event", env.Event, "error", syncErr)
				_ = s.events.MarkProcessed(ctx, env.ID, syncErr.Error())
				return syncErr
			}
			slog.Info("abacate webhook: platform subscription sync triggered", "event_id", env.ID, "event", env.Event)
			_ = s.events.MarkProcessed(ctx, env.ID, "")
			return nil
		}
		slog.Info("abacate webhook ignored (no handler)", "event_id", env.ID, "event", env.Event)
		_ = s.events.MarkProcessed(ctx, env.ID, "")
		return nil
	}

	if dispatchErr := handler(ctx, env); dispatchErr != nil {
		slog.Error("abacate webhook dispatch failed", "event_id", env.ID, "event", env.Event, "error", dispatchErr)
		_ = s.events.MarkProcessed(ctx, env.ID, dispatchErr.Error())
		return dispatchErr
	}
	_ = s.events.MarkProcessed(ctx, env.ID, "")
	return nil
}

func (s *AbacateWebhookService) handleBillingPaid(ctx context.Context, env *abacate.WebhookEnvelope) error {
	var data abacate.BillingPaidData
	if err := json.Unmarshal(env.Data, &data); err != nil {
		return fmt.Errorf("decode billing.paid: %w", err)
	}
	var billingID string
	switch {
	case data.Billing != nil:
		billingID = data.Billing.ID
	case data.PixQrCode != nil:
		billingID = data.PixQrCode.ID
	}
	if billingID == "" {
		return errors.New("billing.paid event has no billing id")
	}
	// An Abacate checkout id belongs to either a charge or a standalone
	// payment. Try the charge first, then fall back to the payment aggregate.
	if s.charges != nil {
		matched, err := s.charges.MarkPaidByCheckoutID(ctx, billingID, data.Payment.Method)
		if err != nil {
			return err
		}
		if matched {
			return nil
		}
	}
	return s.payments.MarkPaidByCheckoutID(ctx, billingID)
}

// handlePayoutEvent settles the withdrawal behind a payout.done / payout.failed
// event.
func (s *AbacateWebhookService) handlePayoutEvent(ctx context.Context, env *abacate.WebhookEnvelope) error {
	var data abacate.PayoutEventData
	if err := json.Unmarshal(env.Data, &data); err != nil {
		return fmt.Errorf("decode %s: %w", env.Event, err)
	}
	if data.Transaction.ExternalID == "" {
		return errors.New("payout event has no external id")
	}
	if s.withdrawals == nil {
		slog.Info("abacate payout webhook received but no withdrawal resolver wired",
			"event_id", env.ID, "event", env.Event)
		return nil
	}
	completed := env.Event == abacate.EventPayoutDone
	matched, err := s.withdrawals.SettleByPayout(ctx, data.Transaction.ExternalID, completed,
		data.Transaction.ReceiptURL, data.Transaction.PlatformFee)
	if err != nil {
		return err
	}
	if !matched {
		slog.Info("abacate payout webhook for unknown withdrawal",
			"event_id", env.ID, "external_id", data.Transaction.ExternalID)
	}
	return nil
}
