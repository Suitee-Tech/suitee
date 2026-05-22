package abacate

import (
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
)

// abacatePublicKey is Abacate Pay's published (non-secret) webhook signing key.
// The X-Webhook-Signature header is base64(HMAC-SHA256(rawBody, abacatePublicKey)).
// It is a constant published by Abacate Pay, not a tenant secret.
const abacatePublicKey = "t9dXRhHHo3yDEj5pVDYz0frf7q6bMKyMRmxxCPIPp3RCplBfXRxqlC6ZpiWmOqj4L63qEaeUOtrCI8P0VMUgo6iIga2ri9ogaHFs0WIIywSMg0q7RmBfybe1E5XJcfC4IW3alNqym0tXoAKkzvfEjZxV6bE0oG2zJrNNYmUCKZyV0KZ3JS8Votf9EAWWYdiDkMkpbMdPggfh1EqHlVkMiTady6jOR3hyzGEHrIz2Ret0xHKMbiqkr9HS1JhNHDX9"

// Webhook event types delivered by Abacate Pay v2.
const (
	EventBillingPaid  = "billing.paid"
	EventPayoutDone   = "payout.done"
	EventPayoutFailed = "payout.failed"
)

// WebhookEnvelope is the common shell of every Abacate Pay webhook delivery.
// Data is kept raw so the dispatcher decodes the event-specific shape lazily.
type WebhookEnvelope struct {
	ID         string          `json:"id"`
	Event      string          `json:"event"`
	APIVersion int             `json:"apiVersion"`
	DevMode    bool            `json:"devMode"`
	Data       json.RawMessage `json:"data"`
}

// BillingPaidData is the payload of a billing.paid event. Exactly one of
// Billing / PixQrCode is populated depending on how the payer paid.
type BillingPaidData struct {
	Payment struct {
		Fee    uint64 `json:"fee"`
		Method string `json:"method"`
		Amount uint64 `json:"amount"`
	} `json:"payment"`
	Billing   *BillingPaidBilling `json:"billing,omitempty"`
	PixQrCode *BillingPaidPix     `json:"pixQrCode,omitempty"`
}

// BillingPaidBilling identifies the paid checkout/billing. ID is the Abacate
// checkout id stored locally as Payment.TransactionID.
type BillingPaidBilling struct {
	ID         string `json:"id"`
	ExternalID string `json:"externalId"`
	Amount     int64  `json:"amount"`
	Status     string `json:"status"`
	URL        string `json:"url"`
}

// BillingPaidPix identifies a paid PIX QR code.
type BillingPaidPix struct {
	ID     string `json:"id"`
	Amount uint64 `json:"amount"`
	Status string `json:"status"`
}

// PayoutEventData is the payload of a payout.done / payout.failed event.
type PayoutEventData struct {
	Transaction PayoutTransaction `json:"transaction"`
}

// PayoutTransaction is the payout carried by a payout webhook event.
type PayoutTransaction struct {
	ID          string `json:"id"`
	ExternalID  string `json:"externalId"`
	Status      string `json:"status"`
	Amount      int64  `json:"amount"`
	PlatformFee int64  `json:"platformFee"`
	ReceiptURL  string `json:"receiptUrl"`
}

// ParseWebhook decodes the raw webhook body into the common envelope.
func ParseWebhook(rawBody []byte) (*WebhookEnvelope, error) {
	var env WebhookEnvelope
	if err := json.Unmarshal(rawBody, &env); err != nil {
		return nil, err
	}
	return &env, nil
}

// VerifyWebhookSignature reports whether signatureB64 (the X-Webhook-Signature
// header) is a valid HMAC-SHA256 of the raw body under Abacate Pay's public
// signing key. Comparison is constant-time.
func VerifyWebhookSignature(rawBody []byte, signatureB64 string) bool {
	if signatureB64 == "" {
		return false
	}
	received, err := base64.StdEncoding.DecodeString(signatureB64)
	if err != nil {
		return false
	}
	mac := hmac.New(sha256.New, []byte(abacatePublicKey))
	mac.Write(rawBody)
	expected := mac.Sum(nil)
	return subtle.ConstantTimeCompare(expected, received) == 1
}
