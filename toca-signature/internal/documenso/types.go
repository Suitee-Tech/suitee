// Package documenso implementa o adapter para a Documenso API v2-beta,
// satisfazendo a mesma interface clicksign.API usada pelo EnvelopeService.
//
// Referência: https://documenso.com/api-reference
// Versão da API alvo: v2-beta (estável no Documenso CE ≥ 1.9.x)
package documenso

import (
	"encoding/json"
	"fmt"
	"strings"
	"time"
)

// ─── Documento ───────────────────────────────────────────────────────────────

// DocumentStatus espelha os status de um documento Documenso.
type DocumentStatus string

const (
	DocumentStatusDraft     DocumentStatus = "DRAFT"
	DocumentStatusPending   DocumentStatus = "PENDING"
	DocumentStatusCompleted DocumentStatus = "COMPLETED"
	DocumentStatusDeclined  DocumentStatus = "DECLINED"
	DocumentStatusCancelled DocumentStatus = "CANCELLED"
)

// DocumentVisibility controla quem pode ver o documento no Documenso.
type DocumentVisibility string

const (
	DocumentVisibilityEveryone   DocumentVisibility = "EVERYONE"
	DocumentVisibilityManagersMe DocumentVisibility = "MANAGERS_AND_ME"
	DocumentVisibilityAdmin      DocumentVisibility = "ADMIN"
)

// CreateDocumentRequest é o payload para POST /api/v2-beta/documents.
type CreateDocumentRequest struct {
	Title        string             `json:"title"`
	Visibility   DocumentVisibility `json:"visibility,omitempty"`
	GlobalAccess bool               `json:"globalAccessAuth,omitempty"`
}

// CreateDocumentResponse é a resposta de POST /api/v2/envelope/create (API v2).
// A API v2 retorna {"id": "string"} em vez de {"documentId": int64}.
type CreateDocumentResponse struct {
	EnvelopeID string `json:"id"`          // API v2: envelope ID como string
	DocumentID int64  `json:"documentId"`  // API v1-beta: legado, pode ser zero
	UploadURL  string `json:"uploadUrl"`   // URL S3 pré-assinada (se houver)
	DocumentData struct {
		ID         string `json:"id"`
		DocumentID int64  `json:"documentId"`
	} `json:"documentData"`
}

// DocumentMeta é a metadata de um envelope retornada pelo GET /api/v2/envelope/{id}.
type DocumentMeta struct {
	ID         string         `json:"id"`
	ExternalID string         `json:"externalId,omitempty"`
	Title      string         `json:"title"`
	Status     DocumentStatus `json:"status"`
	CreatedAt  time.Time      `json:"createdAt"`
	UpdatedAt  time.Time      `json:"updatedAt"`
	// URL do PDF assinado — disponível apenas quando status=COMPLETED.
	SignedDocumentURL string `json:"signedDocumentUrl,omitempty"`
	// Recipients incluídos quando o endpoint retorna recipients embutidos.
	Recipients []RecipientResource `json:"recipients,omitempty"`
}

// SendDocumentRequest é o payload para POST /api/v2-beta/documents/{id}/send.
type SendDocumentRequest struct {
	// SendEmail controla se Documenso envia o email de convite (default: true).
	// Quando false, apenas cria a sessão — o toca-comm envia por OpenWA ou Resend.
	SendEmail bool `json:"sendEmail"`
}

// ─── Recipients (signatários) ─────────────────────────────────────────────────

// RecipientRole espelha o papel do signatário no Documenso.
type RecipientRole string

const (
	RecipientRoleSigner  RecipientRole = "SIGNER"
	RecipientRoleViewer  RecipientRole = "VIEWER"
	RecipientRoleCC      RecipientRole = "CC"
	RecipientRoleApprove RecipientRole = "APPROVER"
)

// RecipientStatus espelha o estado de um signatário.
type RecipientStatus string

const (
	RecipientStatusPending   RecipientStatus = "PENDING"
	RecipientStatusSigned    RecipientStatus = "SIGNED"
	RecipientStatusDeclined  RecipientStatus = "DECLINED"
	RecipientStatusViewed    RecipientStatus = "VIEWED"
	RecipientStatusCompleted RecipientStatus = "COMPLETED"
)

// AddRecipientRequest é o payload para POST /api/v2-beta/documents/{id}/recipients.
type AddRecipientRequest struct {
	Name  string        `json:"name"`
	Email string        `json:"email"`
	Role  RecipientRole `json:"role"`
}

// UpdateRecipientRequest é o payload para PATCH /api/v2-beta/documents/{id}/recipients/{id}.
type UpdateRecipientRequest struct {
	Name  string `json:"name,omitempty"`
	Email string `json:"email,omitempty"`
}

// RecipientResource espelha um signatário retornado pela API Documenso.
type RecipientResource struct {
	ID             int64           `json:"id"`
	DocumentID     int64           `json:"documentId"`
	Name           string          `json:"name"`
	Email          string          `json:"email"`
	Role           RecipientRole   `json:"role"`
	// Status: em DRAFT é vazio; depois de distribute vira PENDING/SIGNED/DECLINED.
	// A API v2 usa signingStatus para o estado de assinatura.
	Status         RecipientStatus `json:"status"`
	SigningToken   string          `json:"token"`          // API v2: campo "token" (não "signingToken")
	SigningURL     string          `json:"signingUrl"`     // URL da signing page (disponível após distribute)
	SignedAt       *time.Time      `json:"signedAt,omitempty"`
	ReadStatus      string `json:"readStatus,omitempty"`      // "OPENED" | "NOT_OPENED"
	SigningStatus   string `json:"signingStatus,omitempty"`   // "SIGNED" | "NOT_SIGNED"
	RejectionReason string `json:"rejectionReason,omitempty"` // motivo informado ao recusar no Documenso
}

// ─── Fields (campos de assinatura) ───────────────────────────────────────────

// FieldType define o tipo de campo no documento.
type FieldType string

const (
	FieldTypeSignature FieldType = "SIGNATURE"
	FieldTypeDate      FieldType = "DATE"
	FieldTypeText      FieldType = "TEXT"
	FieldTypeEmail     FieldType = "EMAIL"
	FieldTypeName      FieldType = "NAME"
	FieldTypeInitials  FieldType = "INITIALS"
	FieldTypeCheckbox  FieldType = "CHECKBOX"
)

// AddFieldRequest é o payload para POST /api/v2-beta/documents/{id}/fields.
type AddFieldRequest struct {
	RecipientID int64     `json:"recipientId"`
	Type        FieldType `json:"type"`
	// Posição em fração da página (0–1). O Documenso aceita coordenadas
	// normalizadas; se não informadas, o campo é adicionado fora do PDF e
	// precisa de posicionamento manual pelo signatário.
	PageNumber int     `json:"pageNumber"`
	PageX      float64 `json:"pageX"`
	PageY      float64 `json:"pageY"`
	PageWidth  float64 `json:"pageWidth"`
	PageHeight float64 `json:"pageHeight"`
}

// ─── Webhooks ─────────────────────────────────────────────────────────────────

// WebhookEventType enumera os eventos que o Documenso envia.
type WebhookEventType string

const (
	// Nível documento — formato legado (Documenso v1) com ponto e lowercase
	WebhookEventDocumentCreated   WebhookEventType = "document.created"
	WebhookEventDocumentSent      WebhookEventType = "document.sent"
	WebhookEventDocumentOpened    WebhookEventType = "document.opened"
	WebhookEventDocumentSigned    WebhookEventType = "document.signed"
	WebhookEventDocumentCompleted WebhookEventType = "document.completed"
	WebhookEventDocumentDeclined  WebhookEventType = "document.declined"
	WebhookEventDocumentCancelled WebhookEventType = "document.cancelled"
	// Nível recipient — legado
	WebhookEventRecipientCompleted WebhookEventType = "recipient.completed"

	// Formato atual (Documenso v2) — uppercase com underscore
	WebhookEventV2DocumentCreated          WebhookEventType = "DOCUMENT_CREATED"
	WebhookEventV2DocumentSent             WebhookEventType = "DOCUMENT_SENT"
	WebhookEventV2DocumentOpened           WebhookEventType = "DOCUMENT_OPENED"
	WebhookEventV2DocumentSigned           WebhookEventType = "DOCUMENT_SIGNED"
	WebhookEventV2DocumentCompleted        WebhookEventType = "DOCUMENT_COMPLETED"
	WebhookEventV2DocumentDeclined         WebhookEventType = "DOCUMENT_REJECTED"
	WebhookEventV2DocumentCancelled        WebhookEventType = "DOCUMENT_CANCELLED"
	WebhookEventV2RecipientCompleted       WebhookEventType = "DOCUMENT_RECIPIENT_COMPLETED"
)

// WebhookPayload é o envelope raiz do POST Documenso → toca-signature.
// Header de autenticação: X-Documenso-Secret: <valor configurado no Documenso>
//
// O Documenso v1 usava campo "data"; o v2 usa "payload".
// Ambos são aceitos aqui (json marshaling usa o primeiro campo encontrado).
type WebhookPayload struct {
	Event     WebhookEventType `json:"event"`
	CreatedAt time.Time        `json:"createdAt"`
	WebhookID string           `json:"webhookId"`
	// Data é o campo v1; Payload é o campo v2. Um será preenchido.
	Data    WebhookData `json:"data"`
	Payload WebhookData `json:"payload"`
}

// EffectiveData retorna o campo de dados preenchido (v2 usa "payload", v1 usa "data").
func (w *WebhookPayload) EffectiveData() WebhookData {
	// v2: Payload preenchido
	if w.Payload.ID != 0 || w.Payload.EnvelopeID != "" {
		return w.Payload
	}
	return w.Data
}

// WebhookData é o campo "data"/"payload" genérico do payload Documenso.
//
// O campo "recipient" pode ser um objeto único (Documenso v1) ou um array
// (Documenso v2+). RawRecipient mantém o JSON bruto para parsing flexível;
// use EffectiveRecipient() para obter o primeiro RecipientResource seguro.
type WebhookData struct {
	// Documento
	ID                int64          `json:"id,omitempty"`
	EnvelopeID        string         `json:"envelopeId,omitempty"`
	Status            DocumentStatus `json:"status,omitempty"`
	Title             string         `json:"title,omitempty"`
	ExternalID        string         `json:"externalId,omitempty"`
	SignedDocumentURL string `json:"signedDocumentUrl,omitempty"`
	RejectionReason   string `json:"rejectionReason,omitempty"`
	// RawRecipient é o JSON bruto de "recipient" — pode ser objeto ou array.
	// Nunca acesse diretamente; use EffectiveRecipient().
	RawRecipient json.RawMessage `json:"recipient,omitempty"`
	// Recipients lista completa (em document.completed)
	Recipients []RecipientResource `json:"recipients,omitempty"`
}

// recipient é um alias interno para evitar recursão em UnmarshalJSON.
type recipient = RecipientResource

// parseRawRecipients decodifica RawRecipient como slice (suporta objeto único ou array).
func (d *WebhookData) parseRawRecipients() []RecipientResource {
	if len(d.RawRecipient) == 0 {
		return nil
	}
	raw := d.RawRecipient
	for _, b := range raw {
		if b == ' ' || b == '\t' || b == '\n' || b == '\r' {
			continue
		}
		switch b {
		case '[':
			var arr []recipient
			if err := json.Unmarshal(raw, &arr); err != nil || len(arr) == 0 {
				return nil
			}
			return arr
		case 'n':
			return nil
		}
		break
	}
	var r recipient
	if err := json.Unmarshal(raw, &r); err != nil {
		return nil
	}
	return []RecipientResource{r}
}

// EffectiveRecipient decodifica RawRecipient tolerando tanto um objeto único
// ({"id":1,...}) quanto um array ([{"id":1,...}]). Retorna nil se vazio ou null.
func (d *WebhookData) EffectiveRecipient() *RecipientResource {
	arr := d.parseRawRecipients()
	if len(arr) == 0 {
		return nil
	}
	r := arr[0]
	return &r
}

func isSignedRecipient(r RecipientResource) bool {
	return strings.EqualFold(r.SigningStatus, "SIGNED") ||
		r.Status == RecipientStatusSigned ||
		r.Status == RecipientStatusCompleted ||
		r.SignedAt != nil
}

func isDeclinedRecipient(r RecipientResource) bool {
	return r.Status == RecipientStatusDeclined ||
		strings.EqualFold(r.SigningStatus, "REJECTED") ||
		strings.EqualFold(r.SigningStatus, "DECLINED")
}

func isOpenedRecipient(r RecipientResource) bool {
	return strings.EqualFold(r.ReadStatus, "OPENED") ||
		r.Status == RecipientStatusViewed
}

// EffectiveRecipientForEvent seleciona o recipient correspondente ao evento quando
// o payload do Documenso v2 envia todos os signatários em "recipient" ou "recipients".
func (d *WebhookData) EffectiveRecipientForEvent(evt WebhookEventType) *RecipientResource {
	candidates := d.parseRawRecipients()
	if len(candidates) == 0 {
		candidates = d.Recipients
	}
	if len(candidates) == 0 {
		return nil
	}
	if len(candidates) == 1 {
		r := candidates[0]
		return &r
	}

	switch evt {
	case WebhookEventDocumentSigned, WebhookEventV2DocumentSigned,
		WebhookEventRecipientCompleted, WebhookEventV2RecipientCompleted:
		var best *RecipientResource
		for i := range candidates {
			cand := candidates[i]
			if !isSignedRecipient(cand) {
				continue
			}
			if best == nil {
				c := cand
				best = &c
				continue
			}
			if cand.SignedAt != nil && (best.SignedAt == nil || cand.SignedAt.After(*best.SignedAt)) {
				c := cand
				best = &c
			}
		}
		if best != nil {
			return best
		}
	case WebhookEventDocumentDeclined, WebhookEventV2DocumentDeclined:
		for i := range candidates {
			if isDeclinedRecipient(candidates[i]) {
				r := candidates[i]
				return &r
			}
		}
	case WebhookEventDocumentOpened, WebhookEventV2DocumentOpened:
		// Prefere quem abriu e ainda não assinou; se todos assinaram, cai no último que abriu.
		var fallback *RecipientResource
		for i := range candidates {
			if !isOpenedRecipient(candidates[i]) {
				continue
			}
			c := candidates[i]
			if !isSignedRecipient(c) {
				return &c
			}
			fallback = &c
		}
		if fallback != nil {
			return fallback
		}
	}

	r := candidates[0]
	return &r
}

// Recipient retorna o primeiro recipient (compatibilidade com código legado).
// Prefira EffectiveRecipient() para novo código.
func (d *WebhookData) Recipient() *RecipientResource {
	return d.EffectiveRecipient()
}

// ─── Mapeamento Clicksign ↔ Documenso ────────────────────────────────────────
//
// O EnvelopeService mantém IDs internos no formato clicksign.API.
// O adapter documenso.API serializa/deserializa para o formato Documenso.
//
// Mapeamento de IDs:
//   EnvelopeID (nosso)  ←→  DocumentID Documenso (int64, convertido para string)
//   SignerID    (nosso)  ←→  RecipientID Documenso (int64, convertido para string)
//   DocumentID  (nosso)  ←→  DocumentID Documenso (mesmo valor — 1 PDF por envelope)

// ─── Erros ───────────────────────────────────────────────────────────────────

// APIError representa um erro retornado pela Documenso API.
type APIError struct {
	Method  string
	URL     string
	Status  int
	Message string
	Body    string
}

func (e *APIError) Error() string {
	if e == nil {
		return ""
	}
	target := e.URL
	if e.Message != "" {
		return fmt.Sprintf("documenso %s %s status=%d message=%q", e.Method, target, e.Status, e.Message)
	}
	return fmt.Sprintf("documenso %s %s status=%d body=%s", e.Method, target, e.Status, e.Body)
}

// documensoErrorBody é o shape do JSON de erro da API Documenso.
type documensoErrorBody struct {
	Message string `json:"message"`
	Code    string `json:"code,omitempty"`
	Status  int    `json:"status,omitempty"`
}
