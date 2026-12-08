package service_test

import (
	"context"
	"testing"
	"time"

	"github.com/oginoino/toca/toca-signature/internal/clicksign"
	"github.com/oginoino/toca/toca-signature/internal/domain/envelope"
	"github.com/oginoino/toca/toca-signature/internal/service"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type dedupWebhookRepo struct {
	*fakeRepo
	seenDeliveries map[string]bool
}

func (r *dedupWebhookRepo) AppendWebhookEvent(ctx context.Context, externalID, eventType, deliveryID string, body []byte, sig, ip string) (string, error) {
	if deliveryID != "" {
		if r.seenDeliveries == nil {
			r.seenDeliveries = map[string]bool{}
		}
		if r.seenDeliveries[deliveryID] {
			return "", envelope.ErrDuplicateWebhookDelivery
		}
		r.seenDeliveries[deliveryID] = true
	}
	return r.fakeRepo.AppendWebhookEvent(ctx, externalID, eventType, deliveryID, body, sig, ip)
}

func TestWebhookProcess_DeduplicatesReplayByDeliveryID(t *testing.T) {
	repo := &dedupWebhookRepo{fakeRepo: newFakeRepo()}
	env := newWebhookEnvelope(t, repo.fakeRepo)
	bus := &recordingBus{}
	svc := service.NewWebhookService(repo, bus)

	payload := clicksign.WebhookPayload{
		Event:    clicksign.WebhookEvent{Name: "sign", OccurredAt: time.Now()},
		Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
		Signer:   &clicksign.WebhookSigner{Key: "cs-key-signer-1"},
	}

	require.NoError(t, svc.Process(context.Background(), payload, []byte(`{}`), "delivery-dup-1", "1.2.3.4", "sig"))
	assert.Len(t, bus.published, 2, "first delivery emits signer_signed + envelope_finished")

	// Exact replay of same delivery_id must be no-op.
	require.NoError(t, svc.Process(context.Background(), payload, []byte(`{}`), "delivery-dup-1", "1.2.3.4", "sig"))
	assert.Len(t, bus.published, 2, "duplicate delivery_id must not re-publish domain events")
}

func TestWebhookProcess_TerminalEnvelopeRejectsLateTerminalTransitions(t *testing.T) {
	for _, evtName := range []string{"refusal", "cancel", "expired", "auto_close", "sign"} {
		evtName := evtName
		t.Run("canceled_"+evtName, func(t *testing.T) {
			repo := newFakeRepo()
			env := newWebhookEnvelope(t, repo)
			env.Status = envelope.StatusCanceled
			repo.byID[env.ID] = env
			bus := &recordingBus{}
			svc := webhookSvc(repo, bus)

			payload := clicksign.WebhookPayload{
				Event:    clicksign.WebhookEvent{Name: evtName, OccurredAt: time.Now()},
				Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
				Signer:   &clicksign.WebhookSigner{Key: "cs-key-signer-1", RefusedReason: "late"},
			}
			require.NoError(t, svc.Process(context.Background(), payload, []byte(`{}`), "del-"+evtName, "1.2.3.4", "sig"))
			assert.Equal(t, envelope.StatusCanceled, repo.byID[env.ID].Status)
			assert.Empty(t, bus.published, "terminal envelope must not emit events for %s", evtName)
		})
	}

	for _, evtName := range []string{"refusal", "cancel", "expired", "sign"} {
		evtName := evtName
		t.Run("finished_"+evtName, func(t *testing.T) {
			repo := newFakeRepo()
			env := newWebhookEnvelope(t, repo)
			env.Status = envelope.StatusFinished
			repo.byID[env.ID] = env
			bus := &recordingBus{}
			svc := webhookSvc(repo, bus)

			payload := clicksign.WebhookPayload{
				Event:    clicksign.WebhookEvent{Name: evtName, OccurredAt: time.Now()},
				Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
				Signer:   &clicksign.WebhookSigner{Key: "cs-key-signer-1", RefusedReason: "late"},
			}
			require.NoError(t, svc.Process(context.Background(), payload, []byte(`{}`), "del-fin-"+evtName, "1.2.3.4", "sig"))
			assert.Equal(t, envelope.StatusFinished, repo.byID[env.ID].Status)
			assert.Empty(t, bus.published, "finished envelope must not downgrade on %s", evtName)
		})
	}
}
