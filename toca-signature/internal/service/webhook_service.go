package service

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/events"
	pkgevents "github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-signature/internal/clicksign"
	"github.com/oginoino/toca/toca-signature/internal/domain/envelope"
)

// WebhookService applies a Clicksign webhook to the local envelope and
// publishes the matching domain events on the bus.
//
// Idempotency is split across two layers:
//  1. Upstream (don't re-apply the same webhook to the envelope): we use the
//     delivery_id (or sha256 of the raw body) as the publisher event_id, so
//     the consumer side is naturally idempotent through events.processed_events.
//  2. Within this method: applying MarkSignerSigned twice is harmless —
//     SignedAt is overwritten with the same timestamp, allSigned recomputes
//     identically.
type WebhookService struct {
	repo     envelope.Repository
	eventBus events.EventBus
	now      func() time.Time
}

func NewWebhookService(repo envelope.Repository, bus events.EventBus) *WebhookService {
	return &WebhookService{repo: repo, eventBus: bus, now: time.Now}
}

// Process is called by the HTTP handler with the parsed payload and the raw
// body (kept for audit + idempotency keying). It returns a non-nil error
// only on technical failures (DB unavailable, bus down). Unknown event types
// are logged-and-acked.
func (s *WebhookService) Process(ctx context.Context, payload clicksign.WebhookPayload, rawBody []byte, deliveryID, sourceIP, sigHeader string) error {
	if deliveryID == "" {
		deliveryID = payload.Event.DeliveryID
	}
	if deliveryID == "" {
		// Fall back to a content-derived id so dedup still works.
		deliveryID = bodyHash(rawBody)
	}

	// Pull the envelope id from any of the top-level locations Clicksign has
	// used historically. v3 reuses the document.key as envelope identifier
	// in webhook payloads, while older v1 wrappers nested it under envelope.
	// Falling back to a placeholder lets us record the event for audit even
	// when we can't correlate to a local envelope (e.g. shape drift on the
	// Clicksign side) — the raw body is the source of truth on disk.
	externalEnvelopeID := extractExternalEnvelopeID(payload)
	auditEnvelopeID := externalEnvelopeID
	if auditEnvelopeID == "" {
		auditEnvelopeID = "unknown:" + deliveryID
	}
	eventName := normalizeEventName(payload.Event.Name)

	// Persist the audit row FIRST — before any domain validation — so a
	// payload with unfamiliar shape still leaves a forensic breadcrumb.
	// Before this change a missing envelope.id silently aborted the handler
	// and produced 200/empty-table, which is indistinguishable from "webhook
	// never arrived" when debugging.
	webhookID, err := s.repo.AppendWebhookEvent(ctx, auditEnvelopeID, eventName, deliveryID, rawBody, sigHeader, sourceIP)
	if err != nil {
		return fmt.Errorf("persist webhook event: %w", err)
	}

	if externalEnvelopeID == "" {
		return s.repo.MarkWebhookProcessed(ctx, webhookID,
			fmt.Sprintf("could not extract envelope id from payload (event=%s)", eventName))
	}

	// Two-step lookup: external_envelope_id first (works when Clicksign sends
	// envelope.id in the payload), document key as fallback (the v3 reality —
	// payload.document.key is the doc UUID we persisted as
	// envelope.Document.ClicksignDocumentKey, NOT the same UUID as
	// envelope.id). Without this fallback every v3 webhook landed on
	// "envelope not found locally" even though the envelope was right there.
	env, err := s.repo.GetByExternalID(ctx, externalEnvelopeID)
	if err != nil {
		_ = s.repo.MarkWebhookProcessed(ctx, webhookID, err.Error())
		return err
	}
	if env == nil && payload.Document != nil && payload.Document.Key != "" {
		env, err = s.repo.GetByDocumentKey(ctx, payload.Document.Key)
		if err != nil {
			_ = s.repo.MarkWebhookProcessed(ctx, webhookID, err.Error())
			return err
		}
	}
	if env == nil {
		// Could be an envelope created outside our system (manual via Clicksign
		// dashboard) or a webhook that arrived before the local INSERT
		// finished. Either way: ack with a marker and let it be — Clicksign
		// won't retry on 200, and a future retransmit will find it.
		return s.repo.MarkWebhookProcessed(ctx, webhookID, "envelope not found locally")
	}

	occurredAt := payload.Event.OccurredAt
	if occurredAt.IsZero() {
		occurredAt = s.now()
	}

	switch eventName {
	case "sign":
		if payload.Signer == nil {
			return s.repo.MarkWebhookProcessed(ctx, webhookID, "sign event without signer")
		}
		signer, allSigned := env.MarkSignerSigned(payload.Signer.Key, occurredAt)
		if signer == nil {
			// Signer key didn't match any local signer. Persist the
			// audit row but don't fail loudly — could be a witness we
			// don't track or a stale webhook.
			return s.repo.MarkWebhookProcessed(ctx, webhookID, "signer key not found")
		}
		if err := s.repo.Update(ctx, env); err != nil {
			_ = s.repo.MarkWebhookProcessed(ctx, webhookID, err.Error())
			return err
		}
		if err := s.publishSignerSigned(ctx, env, signer, occurredAt, deliveryID, payload.Signer.EvidenceURL); err != nil {
			return err
		}
		if allSigned {
			if err := s.publishEnvelopeFinished(ctx, env, occurredAt, deliveryID, signedDocURL(payload.Document)); err != nil {
				return err
			}
		}

	case "auto_close":
		// auto_close fires after every signer has signed. If we somehow
		// missed individual `sign` events, force the envelope to FINISHED
		// AND retroactively mark each pending signer as SIGNED — otherwise
		// the admin UI shows the envelope as Assinado while individual
		// signer rows still display Pendente (mismatch between header and
		// children badges).
		if env.Status != envelope.StatusFinished {
			env.Status = envelope.StatusFinished
			finished := occurredAt
			env.FinishedAt = &finished
			env.UpdatedAt = s.now()
		}
		for i := range env.Signers {
			if env.Signers[i].Status == envelope.SignerStatusSigned ||
				env.Signers[i].Status == envelope.SignerStatusRefused {
				continue
			}
			env.Signers[i].Status = envelope.SignerStatusSigned
			if env.Signers[i].SignedAt == nil {
				signed := occurredAt
				env.Signers[i].SignedAt = &signed
			}
		}
		if err := s.repo.Update(ctx, env); err != nil {
			_ = s.repo.MarkWebhookProcessed(ctx, webhookID, err.Error())
			return err
		}
		if err := s.publishEnvelopeFinished(ctx, env, occurredAt, deliveryID, signedDocURL(payload.Document)); err != nil {
			return err
		}

	case "refusal":
		signerKey := ""
		reason := ""
		if payload.Signer != nil {
			signerKey = payload.Signer.Key
			reason = payload.Signer.RefusedReason
		}
		signer := env.MarkRefused(signerKey, reason)
		if err := s.repo.Update(ctx, env); err != nil {
			_ = s.repo.MarkWebhookProcessed(ctx, webhookID, err.Error())
			return err
		}
		signerID := ""
		if signer != nil {
			signerID = signer.SignerID
		}
		if err := s.publishRefused(ctx, env, signerID, reason, occurredAt, deliveryID); err != nil {
			return err
		}

	case "cancel":
		env.MarkCanceled()
		if err := s.repo.Update(ctx, env); err != nil {
			_ = s.repo.MarkWebhookProcessed(ctx, webhookID, err.Error())
			return err
		}
		// Treat cancel as refused-with-no-signer so toca-deal can release
		// the lock with the same handler.
		if err := s.publishRefused(ctx, env, "", "envelope canceled", occurredAt, deliveryID); err != nil {
			return err
		}

	case "deadline", "expired":
		// Both events terminate the envelope as EXPIRED. A dedicated
		// SignatureExpiredEvent makes the distinction observable downstream
		// (metrics by termination reason) while toca-deal applies the same
		// "back to DRAFT + release lock" recovery as for refusal.
		env.MarkExpired(occurredAt)
		if err := s.repo.Update(ctx, env); err != nil {
			_ = s.repo.MarkWebhookProcessed(ctx, webhookID, err.Error())
			return err
		}
		if err := s.publishExpired(ctx, env, occurredAt, deliveryID); err != nil {
			return err
		}

	case "signature_started":
		// Envelope went from DRAFT to RUNNING — first signers are being
		// notified. Promote the local envelope status and emit the new
		// envelope_started event so toca-deal can move the contract from
		// DRAFT to PENDING_SIGNATURE without waiting for the first signer.
		if env.Status == envelope.StatusDraft || env.Status == envelope.StatusPending {
			env.Status = envelope.StatusRunning
			env.UpdatedAt = s.now()
			if err := s.repo.Update(ctx, env); err != nil {
				_ = s.repo.MarkWebhookProcessed(ctx, webhookID, err.Error())
				return err
			}
		}
		if err := s.publishEnvelopeStarted(ctx, env, occurredAt, deliveryID); err != nil {
			return err
		}

	case "view":
		// Signer opened the signing link. Useful UX signal (admin sees
		// "Visualizado", portal cliente can drop reminders). Only updates
		// the signer; envelope status stays untouched.
		if payload.Signer == nil {
			return s.repo.MarkWebhookProcessed(ctx, webhookID, "view event without signer")
		}
		signer := env.MarkSignerViewed(payload.Signer.Key, occurredAt)
		if signer == nil {
			return s.repo.MarkWebhookProcessed(ctx, webhookID, "signer key not found for view")
		}
		if err := s.repo.Update(ctx, env); err != nil {
			_ = s.repo.MarkWebhookProcessed(ctx, webhookID, err.Error())
			return err
		}
		if err := s.publishSignerViewed(ctx, env, signer, occurredAt, deliveryID); err != nil {
			return err
		}

	case "upload", "add_signer", "request_signature", "update_envelope", "update_signer", "document_closed":
		// Informational events. They are persisted to webhook_events for
		// audit and acked here with an explicit note so the process_error
		// column doubles as "no-op reason" (queryable later).
		return s.repo.MarkWebhookProcessed(ctx, webhookID,
			fmt.Sprintf("no domain action for event=%s", payload.Event.Name))

	default:
		// Unknown event type — persist with a marker so operators can spot
		// new Clicksign events that we haven't taught the service yet.
		return s.repo.MarkWebhookProcessed(ctx, webhookID,
			fmt.Sprintf("unhandled event=%s", payload.Event.Name))
	}

	return s.repo.MarkWebhookProcessed(ctx, webhookID, "")
}

func (s *WebhookService) publishSignerSigned(ctx context.Context, env *envelope.SignatureEnvelope, signer *envelope.Signer, at time.Time, deliveryID, evidenceURL string) error {
	if s.eventBus == nil {
		return nil
	}
	return s.eventBus.PublishReliable(ctx, pkgevents.SignatureSignerSignedEvent{
		EventIDVal: deliveryID + ":signer:" + signer.SignerID,
		Data: pkgevents.SignatureSignerSignedEventPayload{
			TenantID:           env.TenantID,
			ContractID:         env.ContractID,
			EnvelopeID:         env.ID,
			ExternalEnvelopeID: env.ExternalEnvelopeID,
			SignerID:           signer.SignerID,
			SignerEmail:        signer.Email,
			SignedAt:           at.UTC().Format(time.RFC3339),
			EvidenceURL:        evidenceURL,
			Timestamp:          s.now().UTC().Format(time.RFC3339),
		},
	})
}

func (s *WebhookService) publishEnvelopeFinished(ctx context.Context, env *envelope.SignatureEnvelope, at time.Time, deliveryID, signedDoc string) error {
	if s.eventBus == nil {
		return nil
	}
	return s.eventBus.PublishReliable(ctx, pkgevents.SignatureEnvelopeFinishedEvent{
		EventIDVal: deliveryID + ":finished",
		Data: pkgevents.SignatureEnvelopeFinishedEventPayload{
			TenantID:           env.TenantID,
			ContractID:         env.ContractID,
			EnvelopeID:         env.ID,
			ExternalEnvelopeID: env.ExternalEnvelopeID,
			FinishedAt:         at.UTC().Format(time.RFC3339),
			SignedDocumentURL:  signedDoc,
			Timestamp:          s.now().UTC().Format(time.RFC3339),
		},
	})
}

func (s *WebhookService) publishEnvelopeStarted(ctx context.Context, env *envelope.SignatureEnvelope, at time.Time, deliveryID string) error {
	if s.eventBus == nil {
		return nil
	}
	return s.eventBus.PublishReliable(ctx, pkgevents.SignatureEnvelopeStartedEvent{
		EventIDVal: deliveryID + ":started",
		Data: pkgevents.SignatureEnvelopeStartedEventPayload{
			TenantID:           env.TenantID,
			ContractID:         env.ContractID,
			EnvelopeID:         env.ID,
			ExternalEnvelopeID: env.ExternalEnvelopeID,
			StartedAt:          at.UTC().Format(time.RFC3339),
			Timestamp:          s.now().UTC().Format(time.RFC3339),
		},
	})
}

func (s *WebhookService) publishSignerViewed(ctx context.Context, env *envelope.SignatureEnvelope, signer *envelope.Signer, at time.Time, deliveryID string) error {
	if s.eventBus == nil {
		return nil
	}
	return s.eventBus.PublishReliable(ctx, pkgevents.SignatureSignerViewedEvent{
		EventIDVal: deliveryID + ":signer_viewed:" + signer.SignerID,
		Data: pkgevents.SignatureSignerViewedEventPayload{
			TenantID:           env.TenantID,
			ContractID:         env.ContractID,
			EnvelopeID:         env.ID,
			ExternalEnvelopeID: env.ExternalEnvelopeID,
			SignerID:           signer.SignerID,
			SignerEmail:        signer.Email,
			ViewedAt:           at.UTC().Format(time.RFC3339),
			Timestamp:          s.now().UTC().Format(time.RFC3339),
		},
	})
}

func (s *WebhookService) publishExpired(ctx context.Context, env *envelope.SignatureEnvelope, at time.Time, deliveryID string) error {
	if s.eventBus == nil {
		return nil
	}
	return s.eventBus.PublishReliable(ctx, pkgevents.SignatureExpiredEvent{
		EventIDVal: deliveryID + ":expired",
		Data: pkgevents.SignatureExpiredEventPayload{
			TenantID:           env.TenantID,
			ContractID:         env.ContractID,
			EnvelopeID:         env.ID,
			ExternalEnvelopeID: env.ExternalEnvelopeID,
			ExpiredAt:          at.UTC().Format(time.RFC3339),
			Timestamp:          s.now().UTC().Format(time.RFC3339),
		},
	})
}

func (s *WebhookService) publishRefused(ctx context.Context, env *envelope.SignatureEnvelope, signerID, reason string, at time.Time, deliveryID string) error {
	if s.eventBus == nil {
		return nil
	}
	return s.eventBus.PublishReliable(ctx, pkgevents.SignatureRefusedEvent{
		EventIDVal: deliveryID + ":refused",
		Data: pkgevents.SignatureRefusedEventPayload{
			TenantID:           env.TenantID,
			ContractID:         env.ContractID,
			EnvelopeID:         env.ID,
			ExternalEnvelopeID: env.ExternalEnvelopeID,
			SignerID:           signerID,
			Reason:             reason,
			RefusedAt:          at.UTC().Format(time.RFC3339),
			Timestamp:          s.now().UTC().Format(time.RFC3339),
		},
	})
}

func bodyHash(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

// extractExternalEnvelopeID locates the envelope identifier across the shapes
// Clicksign has shipped. v3 webhook payloads (current) put the envelope UUID
// under `document.key`; v1 wrappers used `envelope.id`. Falling through means
// the payload arrived in a shape we don't recognize — the caller persists an
// audit row anyway and the operator inspects raw_body.
func extractExternalEnvelopeID(p clicksign.WebhookPayload) string {
	if p.Envelope != nil && p.Envelope.ID != "" {
		return p.Envelope.ID
	}
	if p.Document != nil && p.Document.Key != "" {
		return p.Document.Key
	}
	return ""
}

// normalizeEventName accepts both the Ruby-style names shown in the Clicksign
// dashboard ("Event::Sign", "Event::AutoClose") and the snake_case form the
// HTTP payload usually carries ("sign", "auto_close"). The dashboard label is
// what operators see when triaging, but the JSON payload has historically
// used the lowercase form; normalizing here means the downstream switch
// matches regardless of which form arrives.
func normalizeEventName(name string) string {
	if name == "" {
		return ""
	}
	trimmed := strings.TrimPrefix(name, "Event::")
	if trimmed == name {
		return name // already in plain form (e.g. "sign", "auto_close")
	}
	// CamelCase ("AutoClose", "DocumentClosed") → snake_case ("auto_close").
	var out strings.Builder
	out.Grow(len(trimmed) + 4)
	for i, r := range trimmed {
		if i > 0 && r >= 'A' && r <= 'Z' {
			out.WriteByte('_')
		}
		if r >= 'A' && r <= 'Z' {
			r = r - 'A' + 'a'
		}
		out.WriteRune(r)
	}
	return out.String()
}

func signedDocURL(d *clicksign.WebhookDocument) string {
	if d == nil {
		return ""
	}
	if d.SignedFileURL != "" {
		return d.SignedFileURL
	}
	return d.DownloadURL
}
