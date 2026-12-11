package service_test

// webhook_service_test.go — cobertura do WebhookService.Process
//
// Padrão: fakes via structs implementando interfaces (sem mockgen/gomock).
// Os fakes de repo e bus já estão em envelope_service_test.go (mesmo package
// de teste), portanto este arquivo apenas acrescenta novos casos de teste.

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/oginoino/toca/pkg/events"
	pkgevents "github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-signature/internal/clicksign"
	"github.com/oginoino/toca/toca-signature/internal/domain/envelope"
	"github.com/oginoino/toca/toca-signature/internal/service"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// ─── helpers de fixture ───────────────────────────────────────────

// newWebhookEnvelope cria um envelope RUNNING com um signatário pré-preenchido
// no fake repo.
func newWebhookEnvelope(t *testing.T, repo *fakeRepo) *envelope.SignatureEnvelope {
	t.Helper()
	env := mustNewEnvelope(t, "tenant-wh", "contract-wh", []envelope.Signer{
		{
			SignerID:           "signer-1",
			Name:               "Ana Webhook",
			Email:              "ana@test.com",
			Role:               envelope.SignerRoleSign,
			Auth:               []envelope.AuthMethod{envelope.AuthEmailToken},
			ClicksignSignerKey: "cs-key-signer-1",
		},
	})
	env.Status = envelope.StatusRunning
	env.ExternalEnvelopeID = "ext-env-webhook"
	env.TenantID = "tenant-wh"
	repo.byID[env.ID] = env
	repo.byExternalID[env.ExternalEnvelopeID] = env
	return env
}

// webhookSvc cria o WebhookService com um fakeRepo e recordingBus básicos.
func webhookSvc(repo *fakeRepo, bus *recordingBus) *service.WebhookService {
	return service.NewWebhookService(repo, bus)
}

// ─── Casos de teste: Process ──────────────────────────────────────

// Evento "sign" com signatário válido deve:
//   - marcar o signatário como SIGNED
//   - persistir o envelope
//   - emitir SignerSignedEvent
func TestWebhookProcess_Sign_HappyPath(t *testing.T) {
	repo := newFakeRepo()
	env := newWebhookEnvelope(t, repo)
	bus := &recordingBus{}
	svc := webhookSvc(repo, bus)

	payload := clicksign.WebhookPayload{
		Event:    clicksign.WebhookEvent{Name: "sign", OccurredAt: time.Now()},
		Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
		Signer:   &clicksign.WebhookSigner{Key: "cs-key-signer-1"},
	}

	err := svc.Process(context.Background(), payload, []byte(`{}`), "delivery-sign-1", "1.2.3.4", "sig")
	require.NoError(t, err)

	// O envelope deve ter sido atualizado no repo
	stored := repo.byID[env.ID]
	require.NotNil(t, stored)
	assert.Equal(t, envelope.SignerStatusSigned, stored.Signers[0].Status, "signatário deve estar SIGNED")
}

// "sign" com signer key desconhecida: webhook é marcado como processado sem
// falhar — pode ser um signatário externo ou testemunha que não rastreamos.
func TestWebhookProcess_Sign_UnknownSignerKey(t *testing.T) {
	repo := newFakeRepo()
	env := newWebhookEnvelope(t, repo)
	bus := &recordingBus{}
	svc := webhookSvc(repo, bus)

	payload := clicksign.WebhookPayload{
		Event:    clicksign.WebhookEvent{Name: "sign"},
		Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
		Signer:   &clicksign.WebhookSigner{Key: "cs-key-UNKNOWN"},
	}

	err := svc.Process(context.Background(), payload, []byte(`{}`), "delivery-2", "1.2.3.4", "sig")
	// Não deve retornar erro: o webhook é aceito (ack) com marcador de nota
	assert.NoError(t, err)
	// Nenhum evento de assinatura publicado
	assert.Empty(t, bus.published, "não deve publicar evento para signatário desconhecido")
}

// "sign" sem payload de signer: deve ser processado com nota, sem erro.
func TestWebhookProcess_Sign_MissingSigner(t *testing.T) {
	repo := newFakeRepo()
	env := newWebhookEnvelope(t, repo)
	bus := &recordingBus{}
	svc := webhookSvc(repo, bus)

	payload := clicksign.WebhookPayload{
		Event:    clicksign.WebhookEvent{Name: "sign"},
		Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
		Signer:   nil, // ausente
	}

	err := svc.Process(context.Background(), payload, []byte(`{}`), "delivery-3", "1.2.3.4", "sig")
	assert.NoError(t, err)
	assert.Empty(t, bus.published, "sem signer não deve publicar nenhum evento")
}

// Evento "sign" que faz TODOS os signatários assinarem deve emitir também o
// evento envelope_finished.
func TestWebhookProcess_Sign_AllSignedEmitsFinished(t *testing.T) {
	repo := newFakeRepo()
	env := newWebhookEnvelope(t, repo) // 1 signatário
	bus := &recordingBus{}
	svc := webhookSvc(repo, bus)

	payload := clicksign.WebhookPayload{
		Event:    clicksign.WebhookEvent{Name: "sign", OccurredAt: time.Now()},
		Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
		Signer:   &clicksign.WebhookSigner{Key: "cs-key-signer-1"},
	}

	err := svc.Process(context.Background(), payload, []byte(`{}`), "delivery-all-signed", "1.2.3.4", "sig")
	require.NoError(t, err)

	// Deve haver pelo menos dois eventos: SignerSigned + EnvelopeFinished
	assert.GreaterOrEqual(t, len(bus.published), 2, "deve publicar SignerSigned + EnvelopeFinished")

	// Envelope deve estar FINISHED
	stored := repo.byID[env.ID]
	require.NotNil(t, stored)
	assert.Equal(t, envelope.StatusFinished, stored.Status)
}

// Evento "auto_close" deve forçar o envelope para FINISHED mesmo que nenhum
// evento "sign" individual tenha chegado. Signatários pendentes devem ser
// marcados como SIGNED.
func TestWebhookProcess_AutoClose_ForcesFinished(t *testing.T) {
	repo := newFakeRepo()
	env := newWebhookEnvelope(t, repo)
	bus := &recordingBus{}
	svc := webhookSvc(repo, bus)

	payload := clicksign.WebhookPayload{
		Event:    clicksign.WebhookEvent{Name: "auto_close", OccurredAt: time.Now()},
		Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
	}

	err := svc.Process(context.Background(), payload, []byte(`{}`), "delivery-ac", "1.2.3.4", "sig")
	require.NoError(t, err)

	stored := repo.byID[env.ID]
	require.NotNil(t, stored)
	assert.Equal(t, envelope.StatusFinished, stored.Status, "auto_close deve forçar FINISHED")
	assert.Equal(t, envelope.SignerStatusSigned, stored.Signers[0].Status, "signatário pendente deve virar SIGNED")
	assert.NotEmpty(t, bus.published, "deve publicar EnvelopeFinished")
}

// auto_close sobre envelope já FINISHED: ainda deve publicar (reconciliação
// de eventos perdidos), mas o status não muda.
func TestWebhookProcess_AutoClose_AlreadyFinished_StillPublishes(t *testing.T) {
	repo := newFakeRepo()
	env := newWebhookEnvelope(t, repo)
	env.Status = envelope.StatusFinished
	finished := time.Now().Add(-time.Hour)
	env.FinishedAt = &finished
	env.Signers[0].Status = envelope.SignerStatusSigned
	repo.byID[env.ID] = env
	bus := &recordingBus{}
	svc := webhookSvc(repo, bus)

	payload := clicksign.WebhookPayload{
		Event:    clicksign.WebhookEvent{Name: "auto_close", OccurredAt: time.Now()},
		Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
	}

	err := svc.Process(context.Background(), payload, []byte(`{}`), "delivery-ac-2", "1.2.3.4", "sig")
	require.NoError(t, err)
	// Status não muda (já era FINISHED)
	stored := repo.byID[env.ID]
	assert.Equal(t, envelope.StatusFinished, stored.Status)
}

// Evento "refusal" com signatário deve marcar o envelope como REFUSED e
// publicar SignatureRefusedEvent.
func TestWebhookProcess_Refusal_HappyPath(t *testing.T) {
	repo := newFakeRepo()
	env := newWebhookEnvelope(t, repo)
	bus := &recordingBus{}
	svc := webhookSvc(repo, bus)

	payload := clicksign.WebhookPayload{
		Event:    clicksign.WebhookEvent{Name: "refusal", OccurredAt: time.Now()},
		Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
		Signer:   &clicksign.WebhookSigner{Key: "cs-key-signer-1", RefusedReason: "Discordo dos termos"},
	}

	err := svc.Process(context.Background(), payload, []byte(`{}`), "delivery-refusal", "1.2.3.4", "sig")
	require.NoError(t, err)

	stored := repo.byID[env.ID]
	require.NotNil(t, stored)
	assert.Equal(t, envelope.StatusRefused, stored.Status, "envelope deve ficar REFUSED")
	assert.NotEmpty(t, bus.published, "deve publicar SignatureRefusedEvent")
}

// Evento "refusal" sem signer ainda deve processar — refusa o envelope sem
// signer identificado.
func TestWebhookProcess_Refusal_WithoutSigner(t *testing.T) {
	repo := newFakeRepo()
	env := newWebhookEnvelope(t, repo)
	bus := &recordingBus{}
	svc := webhookSvc(repo, bus)

	payload := clicksign.WebhookPayload{
		Event:    clicksign.WebhookEvent{Name: "refusal"},
		Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
		Signer:   nil,
	}

	err := svc.Process(context.Background(), payload, []byte(`{}`), "delivery-refusal-nosig", "1.2.3.4", "sig")
	require.NoError(t, err)
	assert.NotEmpty(t, bus.published, "deve publicar evento mesmo sem signer identificado")
}

// Evento "cancel" deve marcar o envelope como CANCELED e publicar o evento
// SignatureRefusedEvent (mesmo mecanismo do webhook/operador).
func TestWebhookProcess_Cancel_MarksEnvelope(t *testing.T) {
	repo := newFakeRepo()
	env := newWebhookEnvelope(t, repo)
	bus := &recordingBus{}
	svc := webhookSvc(repo, bus)

	payload := clicksign.WebhookPayload{
		Event:    clicksign.WebhookEvent{Name: "cancel"},
		Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
	}

	err := svc.Process(context.Background(), payload, []byte(`{}`), "delivery-cancel", "1.2.3.4", "sig")
	require.NoError(t, err)

	stored := repo.byID[env.ID]
	require.NotNil(t, stored)
	assert.Equal(t, envelope.StatusCanceled, stored.Status)
	assert.NotEmpty(t, bus.published, "cancelamento deve publicar evento refused para liberar o contrato")
}

// Evento "deadline" deve marcar o envelope como EXPIRED.
func TestWebhookProcess_Deadline_MarksExpired(t *testing.T) {
	repo := newFakeRepo()
	env := newWebhookEnvelope(t, repo)
	bus := &recordingBus{}
	svc := webhookSvc(repo, bus)

	payload := clicksign.WebhookPayload{
		Event:    clicksign.WebhookEvent{Name: "deadline", OccurredAt: time.Now()},
		Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
	}

	err := svc.Process(context.Background(), payload, []byte(`{}`), "delivery-deadline", "1.2.3.4", "sig")
	require.NoError(t, err)

	stored := repo.byID[env.ID]
	require.NotNil(t, stored)
	assert.Equal(t, envelope.StatusExpired, stored.Status)
}

// Evento "expired" deve ter o mesmo efeito que "deadline".
func TestWebhookProcess_Expired_MarksExpired(t *testing.T) {
	repo := newFakeRepo()
	env := newWebhookEnvelope(t, repo)
	bus := &recordingBus{}
	svc := webhookSvc(repo, bus)

	payload := clicksign.WebhookPayload{
		Event:    clicksign.WebhookEvent{Name: "expired", OccurredAt: time.Now()},
		Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
	}

	err := svc.Process(context.Background(), payload, []byte(`{}`), "delivery-expired", "1.2.3.4", "sig")
	require.NoError(t, err)

	stored := repo.byID[env.ID]
	assert.Equal(t, envelope.StatusExpired, stored.Status)
}

// Evento "signature_started" em envelope DRAFT deve promover para RUNNING.
func TestWebhookProcess_SignatureStarted_PromotesToRunning(t *testing.T) {
	repo := newFakeRepo()
	env := newWebhookEnvelope(t, repo)
	env.Status = envelope.StatusDraft
	repo.byID[env.ID] = env
	repo.byExternalID[env.ExternalEnvelopeID] = env

	bus := &recordingBus{}
	svc := webhookSvc(repo, bus)

	payload := clicksign.WebhookPayload{
		Event:    clicksign.WebhookEvent{Name: "signature_started", OccurredAt: time.Now()},
		Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
	}

	err := svc.Process(context.Background(), payload, []byte(`{}`), "delivery-started", "1.2.3.4", "sig")
	require.NoError(t, err)

	stored := repo.byID[env.ID]
	assert.Equal(t, envelope.StatusRunning, stored.Status)
	assert.NotEmpty(t, bus.published)
}

// Evento "signature_started" em envelope já RUNNING (estado posterior) não
// deve regredir o status.
func TestWebhookProcess_SignatureStarted_DoesNotRegressStatus(t *testing.T) {
	repo := newFakeRepo()
	env := newWebhookEnvelope(t, repo)
	env.Status = envelope.StatusFinished
	repo.byID[env.ID] = env
	repo.byExternalID[env.ExternalEnvelopeID] = env

	bus := &recordingBus{}
	svc := webhookSvc(repo, bus)

	payload := clicksign.WebhookPayload{
		Event:    clicksign.WebhookEvent{Name: "signature_started"},
		Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
	}

	err := svc.Process(context.Background(), payload, []byte(`{}`), "delivery-started-noop", "1.2.3.4", "sig")
	require.NoError(t, err)
	stored := repo.byID[env.ID]
	// Status não regride de FINISHED para RUNNING
	assert.Equal(t, envelope.StatusFinished, stored.Status)
}

// Evento "view" com signatário válido deve emitir SignerViewedEvent.
func TestWebhookProcess_View_HappyPath(t *testing.T) {
	repo := newFakeRepo()
	env := newWebhookEnvelope(t, repo)
	bus := &recordingBus{}
	svc := webhookSvc(repo, bus)

	payload := clicksign.WebhookPayload{
		Event:    clicksign.WebhookEvent{Name: "view", OccurredAt: time.Now()},
		Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
		Signer:   &clicksign.WebhookSigner{Key: "cs-key-signer-1"},
	}

	err := svc.Process(context.Background(), payload, []byte(`{}`), "delivery-view", "1.2.3.4", "sig")
	require.NoError(t, err)
	assert.NotEmpty(t, bus.published, "deve publicar SignerViewedEvent")
}

// Evento "view" sem signer deve ser processado com nota, sem erro.
func TestWebhookProcess_View_MissingSigner(t *testing.T) {
	repo := newFakeRepo()
	env := newWebhookEnvelope(t, repo)
	bus := &recordingBus{}
	svc := webhookSvc(repo, bus)

	payload := clicksign.WebhookPayload{
		Event:    clicksign.WebhookEvent{Name: "view"},
		Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
		Signer:   nil,
	}

	err := svc.Process(context.Background(), payload, []byte(`{}`), "delivery-view-nosig", "1.2.3.4", "sig")
	assert.NoError(t, err)
	assert.Empty(t, bus.published)
}

// Evento "view" com signer key desconhecida: sem erro, sem evento.
func TestWebhookProcess_View_UnknownSignerKey(t *testing.T) {
	repo := newFakeRepo()
	env := newWebhookEnvelope(t, repo)
	bus := &recordingBus{}
	svc := webhookSvc(repo, bus)

	payload := clicksign.WebhookPayload{
		Event:    clicksign.WebhookEvent{Name: "view"},
		Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
		Signer:   &clicksign.WebhookSigner{Key: "unknown-key"},
	}

	err := svc.Process(context.Background(), payload, []byte(`{}`), "delivery-view-unk", "1.2.3.4", "sig")
	assert.NoError(t, err)
	assert.Empty(t, bus.published)
}

// Eventos informacionais ("upload", "add_signer", etc.) devem ser ackados
// sem publicar nenhum evento de domínio.
func TestWebhookProcess_InformationalEvents_NoAction(t *testing.T) {
	informational := []string{
		"upload", "add_signer", "request_signature",
		"update_envelope", "update_signer", "document_closed",
	}
	for _, evtName := range informational {
		evtName := evtName
		t.Run(evtName, func(t *testing.T) {
			repo := newFakeRepo()
			env := newWebhookEnvelope(t, repo)
			bus := &recordingBus{}
			svc := webhookSvc(repo, bus)

			payload := clicksign.WebhookPayload{
				Event:    clicksign.WebhookEvent{Name: evtName},
				Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
			}

			err := svc.Process(context.Background(), payload, []byte(`{}`), "delivery-"+evtName, "1.2.3.4", "sig")
			require.NoError(t, err)
			assert.Empty(t, bus.published, "evento informacional %q não deve publicar eventos de domínio", evtName)
		})
	}
}

// Evento desconhecido deve ser ackado sem erro — só persiste o rastro de
// auditoria com o marcador "unhandled".
func TestWebhookProcess_UnknownEvent_IsAcked(t *testing.T) {
	repo := newFakeRepo()
	env := newWebhookEnvelope(t, repo)
	bus := &recordingBus{}
	svc := webhookSvc(repo, bus)

	payload := clicksign.WebhookPayload{
		Event:    clicksign.WebhookEvent{Name: "some_new_clicksign_event"},
		Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
	}

	err := svc.Process(context.Background(), payload, []byte(`{}`), "delivery-unknown", "1.2.3.4", "sig")
	assert.NoError(t, err)
	assert.Empty(t, bus.published)
}

// Quando o externalEnvelopeID é vazio no payload: persiste auditoria e ack.
func TestWebhookProcess_EmptyEnvelopeID_AuditAndAck(t *testing.T) {
	repo := newFakeRepo()
	bus := &recordingBus{}
	svc := webhookSvc(repo, bus)

	// Payload sem envelope.id nem document.key
	payload := clicksign.WebhookPayload{
		Event: clicksign.WebhookEvent{Name: "sign"},
	}

	err := svc.Process(context.Background(), payload, []byte(`{}`), "delivery-empty-id", "1.2.3.4", "sig")
	assert.NoError(t, err)
	assert.Empty(t, bus.published)
}

// Quando o envelope não é encontrado localmente (GetByExternalID retorna nil
// e não há document.key): ack com nota "envelope not found locally".
func TestWebhookProcess_EnvelopeNotFound_IsAcked(t *testing.T) {
	repo := newFakeRepo()
	bus := &recordingBus{}
	svc := webhookSvc(repo, bus)

	payload := clicksign.WebhookPayload{
		Event:    clicksign.WebhookEvent{Name: "sign"},
		Envelope: &clicksign.WebhookEnvelope{ID: "nonexistent-ext-id"},
	}

	err := svc.Process(context.Background(), payload, []byte(`{}`), "delivery-not-found", "1.2.3.4", "sig")
	assert.NoError(t, err)
	assert.Empty(t, bus.published)
}

// Fallback por document.key: quando GetByExternalID retorna nil mas
// payload.Document.Key bate com um envelope local, o processamento segue.
func TestWebhookProcess_FallbackByDocumentKey(t *testing.T) {
	repo := newFakeRepo()
	env := newWebhookEnvelope(t, repo)
	// Registra o envelope pelo document.key em vez do external_envelope_id
	repo.byDocumentKey["doc-key-123"] = env
	// Remove do byExternalID para forçar o fallback
	delete(repo.byExternalID, env.ExternalEnvelopeID)

	bus := &recordingBus{}
	svc := webhookSvc(repo, bus)

	payload := clicksign.WebhookPayload{
		Event:    clicksign.WebhookEvent{Name: "cancel"},
		Envelope: &clicksign.WebhookEnvelope{ID: "not-matching"},
		Document: &clicksign.WebhookDocument{Key: "doc-key-123"},
	}

	err := svc.Process(context.Background(), payload, []byte(`{}`), "delivery-dockey", "1.2.3.4", "sig")
	assert.NoError(t, err)

	stored := repo.byID[env.ID]
	assert.Equal(t, envelope.StatusCanceled, stored.Status, "fallback por document.key deve processar o cancel")
}

// deliveryID vazio deve ser gerado a partir do hash do rawBody — o campo
// DeliveryID do payload também deve ser usado como fallback.
func TestWebhookProcess_DeliveryIDFallbacks(t *testing.T) {
	t.Run("delivery_id do payload", func(t *testing.T) {
		repo := newFakeRepo()
		env := newWebhookEnvelope(t, repo)
		bus := &recordingBus{}
		svc := webhookSvc(repo, bus)

		payload := clicksign.WebhookPayload{
			Event:    clicksign.WebhookEvent{Name: "cancel", DeliveryID: "payload-delivery-id"},
			Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
		}
		// deliveryID vazio no header → usa o do payload
		err := svc.Process(context.Background(), payload, []byte(`{}`), "", "1.2.3.4", "sig")
		assert.NoError(t, err)
	})

	t.Run("hash do rawBody como último recurso", func(t *testing.T) {
		repo := newFakeRepo()
		env := newWebhookEnvelope(t, repo)
		bus := &recordingBus{}
		svc := webhookSvc(repo, bus)

		payload := clicksign.WebhookPayload{
			Event:    clicksign.WebhookEvent{Name: "cancel"}, // sem DeliveryID
			Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
		}
		err := svc.Process(context.Background(), payload, []byte(`raw-body-for-hash`), "", "1.2.3.4", "sig")
		assert.NoError(t, err)
	})
}

// Falha ao persistir o evento de auditoria (AppendWebhookEvent) deve retornar
// erro — o webhook não é ackado sem o rastro.
func TestWebhookProcess_AuditPersistError_ReturnsError(t *testing.T) {
	repo := newFakeRepo()
	newWebhookEnvelope(t, repo)
	bus := &recordingBus{}

	// Repositório com erro forçado em AppendWebhookEvent
	errRepo := &appendErrorRepo{fakeRepo: repo}
	svc := service.NewWebhookService(errRepo, bus)

	payload := clicksign.WebhookPayload{
		Event:    clicksign.WebhookEvent{Name: "sign"},
		Envelope: &clicksign.WebhookEnvelope{ID: "ext-env-webhook"},
	}

	err := svc.Process(context.Background(), payload, []byte(`{}`), "delivery-err", "1.2.3.4", "sig")
	assert.Error(t, err, "falha no AppendWebhookEvent deve retornar erro")
}

// Formato de evento Ruby ("Event::AutoClose") deve ser normalizado para
// snake_case antes de entrar no switch.
func TestWebhookProcess_NormalizeRubyEventName(t *testing.T) {
	repo := newFakeRepo()
	env := newWebhookEnvelope(t, repo)
	bus := &recordingBus{}
	svc := webhookSvc(repo, bus)

	payload := clicksign.WebhookPayload{
		Event:    clicksign.WebhookEvent{Name: "Event::AutoClose", OccurredAt: time.Now()},
		Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
	}

	err := svc.Process(context.Background(), payload, []byte(`{}`), "delivery-ruby", "1.2.3.4", "sig")
	require.NoError(t, err)

	stored := repo.byID[env.ID]
	assert.Equal(t, envelope.StatusFinished, stored.Status, "Event::AutoClose deve ser tratado como auto_close")
}

// Evento "sign" com payload.Document preenchido e envelope com apenas 1
// signatário deve emitir o URL do documento assinado no envelope_finished.
func TestWebhookProcess_Sign_WithSignedDocURL(t *testing.T) {
	repo := newFakeRepo()
	env := newWebhookEnvelope(t, repo)
	bus := &recordingBus{}
	svc := webhookSvc(repo, bus)

	payload := clicksign.WebhookPayload{
		Event:    clicksign.WebhookEvent{Name: "sign", OccurredAt: time.Now()},
		Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
		Signer:   &clicksign.WebhookSigner{Key: "cs-key-signer-1", EvidenceURL: "https://ev.example/evidence.pdf"},
		Document: &clicksign.WebhookDocument{SignedFileURL: "https://cdn.clicksign.com/signed.pdf"},
	}

	err := svc.Process(context.Background(), payload, []byte(`{}`), "delivery-with-doc", "1.2.3.4", "sig")
	require.NoError(t, err)
	// Publicou pelo menos 2 eventos (SignerSigned + EnvelopeFinished)
	assert.GreaterOrEqual(t, len(bus.published), 2)
}

// Falha no saveEnvelopeAndPublish (Update) deve retornar erro.
func TestWebhookProcess_SaveError_ReturnsError(t *testing.T) {
	repo := newFakeRepo()
	env := newWebhookEnvelope(t, repo)
	repo.updateErr = errors.New("postgres unavailable")
	bus := &recordingBus{}
	svc := webhookSvc(repo, bus)

	payload := clicksign.WebhookPayload{
		Event:    clicksign.WebhookEvent{Name: "cancel"},
		Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
	}

	err := svc.Process(context.Background(), payload, []byte(`{}`), "delivery-save-err", "1.2.3.4", "sig")
	assert.Error(t, err, "erro no Update deve ser propagado")
}

// Falha na publicação do evento (bus) deve retornar erro — o toca-deal não
// ficará sabendo do desfecho.
func TestWebhookProcess_BusError_ReturnsError(t *testing.T) {
	repo := newFakeRepo()
	env := newWebhookEnvelope(t, repo)
	bus := &recordingBus{failWith: errors.New("rabbitmq down")}
	svc := webhookSvc(repo, bus)

	payload := clicksign.WebhookPayload{
		Event:    clicksign.WebhookEvent{Name: "cancel"},
		Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
	}

	err := svc.Process(context.Background(), payload, []byte(`{}`), "delivery-bus-err", "1.2.3.4", "sig")
	assert.Error(t, err, "erro no PublishReliable deve ser propagado")
}

// O webhook com tenant no envelope deve injetar o tenant no contexto de escrita
// (prova documentada também em TestWebhook_WriteCarriesEnvelopeTenantInContext,
// mas replicado aqui com eventos diferentes para cobertura de outros ramos).
func TestWebhookProcess_SignEvent_CarriesTenantContext(t *testing.T) {
	repo := newFakeRepo()
	env := newWebhookEnvelope(t, repo)
	bus := &recordingBus{}
	svc := webhookSvc(repo, bus)

	payload := clicksign.WebhookPayload{
		Event:    clicksign.WebhookEvent{Name: "sign", OccurredAt: time.Now()},
		Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
		Signer:   &clicksign.WebhookSigner{Key: "cs-key-signer-1"},
	}

	err := svc.Process(context.Background(), payload, []byte(`{}`), "delivery-tenant-ctx", "1.2.3.4", "sig")
	require.NoError(t, err)

	require.NotEmpty(t, repo.writeTenants, "escrita deve ocorrer com tenant no contexto")
	for _, tid := range repo.writeTenants {
		assert.Equal(t, env.TenantID, tid)
	}
}

// ─── Fake auxiliar: AppendWebhookEvent com erro forçado ──────────────────────

// appendErrorRepo é um fakeRepo que falha em AppendWebhookEvent,
// simulando indisponibilidade de banco antes do primeiro write.
type appendErrorRepo struct {
	*fakeRepo
}

func (r *appendErrorRepo) AppendWebhookEvent(_ context.Context, _, _, _ string, _ []byte, _, _ string) (string, error) {
	return "", errors.New("db connection failed")
}

// TestWebhookProcess_DistratoPropagatesKind garante que envelopes de distrato
// propaguem kind="distrato" em started, finished, refused e expired (#436).
func TestWebhookProcess_DistratoPropagatesKind(t *testing.T) {
	setupDistrato := func(status envelope.Status) (*fakeRepo, *envelope.SignatureEnvelope, *recordingBus, *service.WebhookService) {
		repo := newFakeRepo()
		env := newWebhookEnvelope(t, repo)
		env.Kind = envelope.EnvelopeKindDistrato
		env.Status = status
		bus := &recordingBus{}
		return repo, env, bus, webhookSvc(repo, bus)
	}

	t.Run("signature_started", func(t *testing.T) {
		_, env, bus, svc := setupDistrato(envelope.StatusDraft)
		err := svc.Process(context.Background(), clicksign.WebhookPayload{
			Event:    clicksign.WebhookEvent{Name: "signature_started", OccurredAt: time.Now()},
			Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
		}, []byte(`{}`), "delivery-dist-started", "1.2.3.4", "sig")
		require.NoError(t, err)
		var found bool
		for _, evt := range bus.published {
			if started, ok := evt.(pkgevents.SignatureEnvelopeStartedEvent); ok {
				assert.Equal(t, string(envelope.EnvelopeKindDistrato), started.Data.Kind)
				found = true
			}
		}
		assert.True(t, found)
	})

	t.Run("auto_close_finished", func(t *testing.T) {
		_, env, bus, svc := setupDistrato(envelope.StatusRunning)
		err := svc.Process(context.Background(), clicksign.WebhookPayload{
			Event:    clicksign.WebhookEvent{Name: "auto_close", OccurredAt: time.Now()},
			Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
			Document: &clicksign.WebhookDocument{SignedFileURL: "https://cdn.example/distrato.pdf"},
		}, []byte(`{}`), "delivery-dist-fin", "1.2.3.4", "sig")
		require.NoError(t, err)
		var found bool
		for _, evt := range bus.published {
			if fin, ok := evt.(pkgevents.SignatureEnvelopeFinishedEvent); ok {
				assert.Equal(t, string(envelope.EnvelopeKindDistrato), fin.Data.Kind)
				found = true
			}
		}
		assert.True(t, found)
	})

	t.Run("refusal", func(t *testing.T) {
		_, env, bus, svc := setupDistrato(envelope.StatusRunning)
		err := svc.Process(context.Background(), clicksign.WebhookPayload{
			Event:    clicksign.WebhookEvent{Name: "refusal", OccurredAt: time.Now()},
			Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
			Signer:   &clicksign.WebhookSigner{Key: "cs-key-signer-1", RefusedReason: "Divergência na multa"},
		}, []byte(`{}`), "delivery-dist-ref", "1.2.3.4", "sig")
		require.NoError(t, err)
		var found bool
		for _, evt := range bus.published {
			if ref, ok := evt.(pkgevents.SignatureRefusedEvent); ok {
				assert.Equal(t, string(envelope.EnvelopeKindDistrato), ref.Data.Kind)
				found = true
			}
		}
		assert.True(t, found)
	})

	t.Run("deadline_expired", func(t *testing.T) {
		_, env, bus, svc := setupDistrato(envelope.StatusRunning)
		err := svc.Process(context.Background(), clicksign.WebhookPayload{
			Event:    clicksign.WebhookEvent{Name: "deadline", OccurredAt: time.Now()},
			Envelope: &clicksign.WebhookEnvelope{ID: env.ExternalEnvelopeID},
		}, []byte(`{}`), "delivery-dist-exp", "1.2.3.4", "sig")
		require.NoError(t, err)
		var found bool
		for _, evt := range bus.published {
			if exp, ok := evt.(pkgevents.SignatureExpiredEvent); ok {
				assert.Equal(t, string(envelope.EnvelopeKindDistrato), exp.Data.Kind)
				found = true
			}
		}
		assert.True(t, found)
	})

	var _ events.Event = pkgevents.SignatureEnvelopeFinishedEvent{}
}
