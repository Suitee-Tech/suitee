package service_test

import (
	"context"
	"errors"
	"testing"
	"time"

	pkgevents "github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-signature/internal/clicksign"
	"github.com/oginoino/toca/toca-signature/internal/domain/envelope"
	"github.com/oginoino/toca/toca-signature/internal/service"
)

type errorRecorderRepo struct {
	*fakeRepo
	recordedErrors []string
	updateErr      error
}

func (r *errorRecorderRepo) AppendWebhookEvent(_ context.Context, _, _, _ string, _ []byte, _, _ string) (string, error) {
	return "wh-err-1", nil
}

func (r *errorRecorderRepo) Update(ctx context.Context, env *envelope.SignatureEnvelope) error {
	if r.updateErr != nil {
		return r.updateErr
	}
	return r.fakeRepo.Update(ctx, env)
}

func (r *errorRecorderRepo) RecordWebhookError(_ context.Context, webhookID, processError string) error {
	r.recordedErrors = append(r.recordedErrors, webhookID+":"+processError)
	return nil
}

func TestWebhookProcess_HandlesDocumensoLifecycleAndEmailFallbacks(t *testing.T) {
	now := time.Now().UTC()

	t.Run("signature_started promotes draft/pending envelope to RUNNING", func(t *testing.T) {
		repo := newFakeRepo()
		env := newWebhookEnvelope(t, repo)
		env.Status = envelope.StatusPending
		_ = repo.Update(context.Background(), env)
		bus := &recordingBus{}
		svc := webhookSvc(repo, bus)

		err := svc.Process(context.Background(), clicksign.WebhookPayload{
			Event:    clicksign.WebhookEvent{Name: "signature_started", OccurredAt: now},
			Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
		}, []byte(`{"event":"DOCUMENT_SENT"}`), "del-start", "1.2.3.4", "sec")
		if err != nil {
			t.Fatalf("Process signature_started: %v", err)
		}
		if repo.byID[env.ID].Status != envelope.StatusRunning {
			t.Fatalf("status = %s, want RUNNING", repo.byID[env.ID].Status)
		}
	})

	t.Run("view matches signer by email when provider key differs", func(t *testing.T) {
		repo := newFakeRepo()
		env := newWebhookEnvelope(t, repo)
		bus := &recordingBus{}
		svc := webhookSvc(repo, bus)

		err := svc.Process(context.Background(), clicksign.WebhookPayload{
			Event:    clicksign.WebhookEvent{Name: "view", OccurredAt: now},
			Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
			Signer:   &clicksign.WebhookSigner{Key: "documenso-recipient-999", Email: env.Signers[0].Email},
		}, []byte(`{"event":"DOCUMENT_OPENED"}`), "del-view", "1.2.3.4", "sec")
		if err != nil {
			t.Fatalf("Process view: %v", err)
		}
		if repo.byID[env.ID].Signers[0].Status != envelope.SignerStatusViewed {
			t.Fatalf("signer status = %s, want VIEWED", repo.byID[env.ID].Signers[0].Status)
		}
	})

	t.Run("refusal matches signer by email fallback and sets REFUSED", func(t *testing.T) {
		repo := newFakeRepo()
		env := newWebhookEnvelope(t, repo)
		bus := &recordingBus{}
		svc := webhookSvc(repo, bus)

		err := svc.Process(context.Background(), clicksign.WebhookPayload{
			Event:    clicksign.WebhookEvent{Name: "refusal", OccurredAt: now},
			Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
			Signer:   &clicksign.WebhookSigner{Key: "mismatch-id", Email: env.Signers[0].Email, RefusedReason: "Taxa incorreta"},
		}, []byte(`{"event":"DOCUMENT_REJECTED"}`), "del-refuse", "1.2.3.4", "sec")
		if err != nil {
			t.Fatalf("Process refusal: %v", err)
		}
		stored := repo.byID[env.ID]
		if stored.Status != envelope.StatusRefused || stored.Signers[0].Status != envelope.SignerStatusRefused {
			t.Fatalf("unexpected envelope/signer status: %s / %s", stored.Status, stored.Signers[0].Status)
		}
		var foundReason string
		for _, evt := range bus.published {
			if ref, ok := evt.(pkgevents.SignatureRefusedEvent); ok {
				foundReason = ref.Data.Reason
			}
		}
		if foundReason != "Taxa incorreta" {
			t.Fatalf("refused reason = %q, want Taxa incorreta", foundReason)
		}
	})

	t.Run("save failure calls RecordWebhookError instead of MarkWebhookProcessed", func(t *testing.T) {
		base := newFakeRepo()
		env := newWebhookEnvelope(t, base)
		recRepo := &errorRecorderRepo{fakeRepo: base, updateErr: errors.New("db write conflict")}
		svc := service.NewWebhookService(recRepo, &recordingBus{})

		err := svc.Process(context.Background(), clicksign.WebhookPayload{
			Event:    clicksign.WebhookEvent{Name: "cancel", OccurredAt: now},
			Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
		}, []byte(`{"event":"cancel"}`), "del-fail", "1.2.3.4", "sec")
		if err == nil {
			t.Fatal("expected error from failing Update")
		}
		if len(recRepo.recordedErrors) != 1 {
			t.Fatalf("expected RecordWebhookError to be called, got %v", recRepo.recordedErrors)
		}
	})
}

func TestReconcile_HandlesRemoteRefusedEnvelope(t *testing.T) {
	repo := newFakeRepo()
	env := newWebhookEnvelope(t, repo)
	cs := &fakeClicksign{getStatus: "refused"}
	bus := &recordingBus{}
	svc := service.NewEnvelopeService(repo, cs, &stubCreds{}, &fakeDeal{contract: sampleContract()}, &stubPDF{}, bus)

	got, err := svc.Reconcile(context.Background(), env.TenantID, env.ID)
	if err != nil {
		t.Fatalf("Reconcile refused: %v", err)
	}
	if got.Status != envelope.StatusRefused {
		t.Fatalf("reconciled status = %s, want REFUSED", got.Status)
	}
	var found bool
	for _, evt := range bus.published {
		if _, ok := evt.(pkgevents.SignatureRefusedEvent); ok {
			found = true
		}
	}
	if !found {
		t.Fatal("expected SignatureRefusedEvent after reconciling refused envelope")
	}
}
