// Package documenso — webhook verification e parsing.
//
// O Documenso autentica seus webhooks via o header X-Documenso-Secret.
// O valor é um segredo estático configurado em cada webhook registration
// (não é HMAC — é uma comparação direta de string em tempo constante).
//
// Se o campo DOCUMENSO_WEBHOOK_SECRET estiver vazio, a verificação falha
// por segurança (fail-closed), igual à lógica do clicksign/webhook.go.
package documenso

import (
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/oginoino/toca/toca-signature/internal/clicksign"
)

const (
	// WebhookSecretHeader é o nome do header enviado pelo Documenso.
	WebhookSecretHeader = "X-Documenso-Secret"
)

// VerifySecret valida o header X-Documenso-Secret.
// Usa comparação em tempo constante para evitar timing attacks.
func VerifySecret(headerVal, secret string) error {
	if secret == "" {
		return errors.New("webhook secret not configured")
	}
	if headerVal == "" {
		return fmt.Errorf("missing %s header", WebhookSecretHeader)
	}
	if subtle.ConstantTimeCompare([]byte(headerVal), []byte(secret)) != 1 {
		return errors.New("invalid webhook secret")
	}
	return nil
}

// ParsePayload decodifica o corpo JSON do webhook Documenso.
func ParsePayload(body []byte) (*WebhookPayload, error) {
	var p WebhookPayload
	if err := json.Unmarshal(body, &p); err != nil {
		return nil, fmt.Errorf("parse documenso webhook: %w", err)
	}
	return &p, nil
}

// ─── Mapeamento de eventos Documenso → eventos Clicksign (compat. layer) ─────
//
// O WebhookService do toca-signature foi construído para consumir eventos no
// shape do Clicksign (clicksign.WebhookPayload). Para evitar reescrever o
// WebhookService nesta fase, o adapter traduz WebhookPayload Documenso para
// clicksign.WebhookPayload antes de entregar ao service layer.
//
// Mapeamento:
//   document.sent       → "signature_started" (envelope ativado)
//   document.opened     → "view"              (recipient abriu a signing page)
//   document.signed     → "sign"              (recipient assinou)
//   document.completed  → "auto_close"        (todos assinaram — envelope fechado)
//   document.declined   → "refusal"           (recipient recusou)
//   document.cancelled  → "cancel"            (cancelado manualmente)

// ToClicksignPayload traduz um WebhookPayload Documenso para o formato interno
// clicksign.WebhookPayload. Retorna nil e um erro descritivo se o evento não
// tiver mapeamento (eventos desconhecidos devem ser ignorados, não rejeitados).
func ToClicksignPayload(p *WebhookPayload) (*clicksign.WebhookPayload, error) {
	if p == nil {
		return nil, errors.New("nil documenso webhook payload")
	}

	csEvent, err := mapEventName(p.Event)
	if err != nil {
		return nil, err
	}

	out := &clicksign.WebhookPayload{
		Event: clicksign.WebhookEvent{
			Name:       csEvent,
			OccurredAt: p.CreatedAt,
		},
	}

	// Usar EffectiveData para suportar v1 (campo "data") e v2 (campo "payload")
	data := p.EffectiveData()

	// Envelope (documento Documenso → envelope Clicksign)
	// Usar EnvelopeID (v2) como identificador principal; fallback para ID numérico (v1)
	envelopeKey := data.EnvelopeID
	if envelopeKey == "" && data.ID != 0 {
		envelopeKey = fmt.Sprintf("%d", data.ID)
	}
	if envelopeKey != "" {
		out.Envelope = &clicksign.WebhookEnvelope{
			ID:     envelopeKey,
			Status: mapDocumentStatus(data.Status),
		}

		// URL do documento assinado — disponível em document.completed
		if data.SignedDocumentURL != "" {
			out.Document = &clicksign.WebhookDocument{
				Key:           envelopeKey,
				SignedFileURL: data.SignedDocumentURL,
				DownloadURL:   data.SignedDocumentURL,
			}
		}
	}

	// Recipient (signatário Documenso → signer Clicksign)
	if r := data.EffectiveRecipientForEvent(p.Event); r != nil {
		reason := r.RejectionReason
		if reason == "" {
			reason = data.RejectionReason
		}
		out.Signer = &clicksign.WebhookSigner{
			Key:           fmt.Sprintf("%d", r.ID),
			Email:         r.Email,
			Name:          r.Name,
			RefusedReason: reason,
		}
		if r.SignedAt != nil {
			s := r.SignedAt.Format("2006-01-02T15:04:05Z07:00")
			out.Signer.SignAt = &s
		}
	} else if data.RejectionReason != "" {
		out.Signer = &clicksign.WebhookSigner{
			RefusedReason: data.RejectionReason,
		}
	}

	return out, nil
}

// mapEventName converte o tipo de evento Documenso no nome de evento interno
// (string que o clicksign.WebhookEvent.Name usa).
func mapEventName(evt WebhookEventType) (string, error) {
	switch evt {
	// Formato legado v1 (lowercase com ponto)
	case WebhookEventDocumentSent:
		return "signature_started", nil
	case WebhookEventDocumentOpened:
		return "view", nil
	case WebhookEventDocumentSigned:
		return "sign", nil
	case WebhookEventDocumentCompleted:
		return "auto_close", nil
	case WebhookEventDocumentDeclined:
		return "refusal", nil
	case WebhookEventDocumentCancelled:
		return "cancel", nil
	case WebhookEventDocumentCreated, WebhookEventRecipientCompleted:
		// Eventos informativos — sem ação no EnvelopeService.
		return "noop", nil

	// Formato atual v2 (uppercase com underscore)
	case WebhookEventV2DocumentSent:
		return "signature_started", nil
	case WebhookEventV2DocumentOpened:
		return "view", nil
	case WebhookEventV2DocumentSigned:
		return "sign", nil
	case WebhookEventV2DocumentCompleted:
		return "auto_close", nil
	case WebhookEventV2DocumentDeclined:
		return "refusal", nil
	case WebhookEventV2DocumentCancelled:
		return "cancel", nil
	case WebhookEventV2DocumentCreated, WebhookEventV2RecipientCompleted:
		return "noop", nil

	default:
		return "", fmt.Errorf("unknown documenso event: %q", evt)
	}
}

// mapDocumentStatus converte DocumentStatus Documenso para o status string
// usado internamente (que espelha o vocabulário Clicksign).
func mapDocumentStatus(s DocumentStatus) string {
	switch s {
	case DocumentStatusDraft:
		return "draft"
	case DocumentStatusPending:
		return "running"
	case DocumentStatusCompleted:
		return "closed"
	case DocumentStatusDeclined:
		return "refused"
	case DocumentStatusCancelled:
		return "canceled"
	default:
		return string(s)
	}
}
