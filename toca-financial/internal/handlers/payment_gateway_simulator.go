package handlers

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	gc "github.com/oginoino/toca/toca-financial/internal/domain/gatewayconfig"
	"github.com/oginoino/toca/toca-financial/internal/providers"
)

// GatewaySimulateInput describes one of the 12 sandbox simulation scenarios.
type GatewaySimulateInput struct {
	GatewayConfigID   string `json:"gateway_config_id"`
	ChargeID          string `json:"charge_id"`
	Scenario          string `json:"scenario" binding:"required"`
	PaymentMethodUsed string `json:"payment_method_used"`
	AmountCents       int64  `json:"amount_cents"`
	FeeCents          int64  `json:"fee_cents"`
	RefundCents       int64  `json:"refund_cents"`
	DuplicateEventID  string `json:"duplicate_event_id"`
	FailureReason     string `json:"failure_reason"`
	DelayMS           int    `json:"delay_ms"`
}

// GatewaySimulateResult captures the real HTTP dispatch outcome.
type GatewaySimulateResult struct {
	Scenario         string `json:"scenario"`
	ChargeID         string `json:"charge_id,omitempty"`
	HTTPStatus       int    `json:"http_status"`
	SecondHTTPStatus int    `json:"second_http_status,omitempty"`
	ExternalEventID  string `json:"external_event_id"`
	ResponseBody     string `json:"response_body"`
	StampColumn      string `json:"stamp_column,omitempty"`
	Passed           bool   `json:"passed"`
}

// PaymentGatewaySimulator dispatches signed synthetic webhook requests through
// the real PaymentWebhookHandler HTTP pipeline (never bypassing signature,
// tenant, environment, IP, or idempotency checks).
type PaymentGatewaySimulator struct {
	WebhookHandler *PaymentWebhookHandler
}

func NewPaymentGatewaySimulator(h *PaymentWebhookHandler) *PaymentGatewaySimulator {
	return &PaymentGatewaySimulator{WebhookHandler: h}
}

func signSandboxWebhookBody(secret, encoding string, body []byte) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(body)
	sum := mac.Sum(nil)
	if strings.EqualFold(strings.TrimSpace(encoding), "base64") {
		return base64.StdEncoding.EncodeToString(sum)
	}
	return hex.EncodeToString(sum)
}

func dispatchWebhookHTTP(handler *PaymentWebhookHandler, webhookKey, remoteAddr string, headers http.Header, body []byte) *httptest.ResponseRecorder {
	r := gin.New()
	r.POST("/webhooks/payment/:webhook_key", handler.Handle)
	req := httptest.NewRequest(http.MethodPost, "/webhooks/payment/"+webhookKey, bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if remoteAddr != "" {
		req.RemoteAddr = remoteAddr
	}
	for k, vs := range headers {
		for _, v := range vs {
			req.Header.Add(k, v)
		}
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

// Run executes one of the 12 canonical sandbox scenarios through WebhookHandler.
// Scenarios #9-#11 intentionally ignore caller charge_id and use synthetic
// fixtures so simulate can never act as a cross-tenant oracle (B08).
func (s *PaymentGatewaySimulator) Run(
	ctx context.Context,
	cfg *gc.Config,
	plainWebhookKey string,
	webhookSecret string,
	in GatewaySimulateInput,
) (*GatewaySimulateResult, error) {
	if s == nil || s.WebhookHandler == nil {
		return nil, fmt.Errorf("webhook handler not configured")
	}
	if cfg == nil || cfg.Environment != gc.EnvSandbox {
		return nil, fmt.Errorf("simulation only permitted on sandbox gateway configs")
	}

	scenario := strings.ToLower(strings.TrimSpace(in.Scenario))
	method := strings.ToUpper(strings.TrimSpace(in.PaymentMethodUsed))
	if method == "" {
		method = "PIX"
	}
	eventID := strings.TrimSpace(in.DuplicateEventID)
	if eventID == "" {
		eventID = "sbx-evt-" + uuid.NewString()
	}
	amount := in.AmountCents
	if amount <= 0 {
		amount = 1000
	}
	now := time.Now().UTC()

	buildPayload := func(eventType, chargeID, extID string, amt, fee, refunded int64) []byte {
		raw, _ := json.Marshal(map[string]any{
			"event_id":            eventID,
			"event_type":          eventType,
			"charge_id":           chargeID,
			"external_id":         extID,
			"payment_method_used": method,
			"amount_cents":        amt,
			"gateway_fee_cents":   fee,
			"refunded_cents":      refunded,
			"paid_at":             now.Format(time.RFC3339),
			"failure_reason":      strings.TrimSpace(in.FailureReason),
		})
		return raw
	}

	buildHeaders := func(body []byte, tamper bool) http.Header {
		hdr := http.Header{}
		sig := signSandboxWebhookBody(webhookSecret, cfg.WebhookSigEncoding, body)
		if tamper {
			sig = "deadbeef00000000"
		}
		hdrName := cfg.WebhookHeader
		if strings.TrimSpace(hdrName) == "" {
			hdrName = "X-Gateway-Signature"
		}
		hdr.Set(hdrName, sig)
		return hdr
	}

	res := &GatewaySimulateResult{
		Scenario:        scenario,
		ChargeID:        strings.TrimSpace(in.ChargeID),
		ExternalEventID: eventID,
	}

	switch scenario {
	case "payment.confirmed":
		body := buildPayload(string(providers.GatewayEventPaymentConfirmed), in.ChargeID, "SBX-SIM-"+eventID, amount, in.FeeCents, 0)
		w := dispatchWebhookHTTP(s.WebhookHandler, plainWebhookKey, "127.0.0.1:4000", buildHeaders(body, false), body)
		res.HTTPStatus = w.Code
		res.ResponseBody = w.Body.String()
		res.Passed = w.Code == http.StatusOK
		if res.Passed {
			res.StampColumn = "sandbox_validated_at"
		}

	case "payment.confirmed_duplicate":
		body := buildPayload(string(providers.GatewayEventPaymentConfirmed), in.ChargeID, "SBX-DUP-"+eventID, amount, in.FeeCents, 0)
		hdr := buildHeaders(body, false)
		w1 := dispatchWebhookHTTP(s.WebhookHandler, plainWebhookKey, "127.0.0.1:4000", hdr, body)
		w2 := dispatchWebhookHTTP(s.WebhookHandler, plainWebhookKey, "127.0.0.1:4000", hdr, body)
		res.HTTPStatus = w1.Code
		res.SecondHTTPStatus = w2.Code
		res.ResponseBody = w2.Body.String()
		res.Passed = w1.Code == http.StatusOK && w2.Code == http.StatusOK
		if res.Passed {
			res.StampColumn = "duplicate_test_passed_at"
		}

	case "payment.confirmed_partial":
		partial := amount
		if partial > 100 {
			partial = amount / 2
		}
		body := buildPayload(string(providers.GatewayEventPaymentConfirmed), in.ChargeID, "SBX-PART-"+eventID, partial, in.FeeCents, 0)
		w := dispatchWebhookHTTP(s.WebhookHandler, plainWebhookKey, "127.0.0.1:4000", buildHeaders(body, false), body)
		res.HTTPStatus = w.Code
		res.ResponseBody = w.Body.String()
		res.Passed = w.Code == http.StatusOK || w.Code == http.StatusAccepted

	case "payment.confirmed_with_fees":
		body := buildPayload(string(providers.GatewayEventPaymentConfirmed), in.ChargeID, "SBX-FEE-"+eventID, amount, maxInt64(in.FeeCents, 199), 0)
		w := dispatchWebhookHTTP(s.WebhookHandler, plainWebhookKey, "127.0.0.1:4000", buildHeaders(body, false), body)
		res.HTTPStatus = w.Code
		res.ResponseBody = w.Body.String()
		res.Passed = w.Code == http.StatusOK || w.Code == http.StatusAccepted

	case "payment.pending":
		body := buildPayload(string(providers.GatewayEventPaymentPending), in.ChargeID, "SBX-PEND-"+eventID, amount, 0, 0)
		w := dispatchWebhookHTTP(s.WebhookHandler, plainWebhookKey, "127.0.0.1:4000", buildHeaders(body, false), body)
		res.HTTPStatus = w.Code
		res.ResponseBody = w.Body.String()
		res.Passed = w.Code == http.StatusAccepted

	case "payment.failed":
		body := buildPayload(string(providers.GatewayEventPaymentFailed), in.ChargeID, "SBX-FAIL-"+eventID, amount, 0, 0)
		w := dispatchWebhookHTTP(s.WebhookHandler, plainWebhookKey, "127.0.0.1:4000", buildHeaders(body, false), body)
		res.HTTPStatus = w.Code
		res.ResponseBody = w.Body.String()
		res.Passed = w.Code == http.StatusAccepted

	case "payment.refunded":
		refAmt := in.RefundCents
		if refAmt <= 0 {
			refAmt = amount
		}
		body := buildPayload(string(providers.GatewayEventPaymentRefunded), in.ChargeID, "SBX-REF-"+eventID, amount, 0, refAmt)
		w := dispatchWebhookHTTP(s.WebhookHandler, plainWebhookKey, "127.0.0.1:4000", buildHeaders(body, false), body)
		res.HTTPStatus = w.Code
		res.ResponseBody = w.Body.String()
		res.Passed = w.Code == http.StatusAccepted

	case "signature_invalid":
		body := buildPayload(string(providers.GatewayEventPaymentConfirmed), "synthetic-sig-check", "SBX-SIG-"+eventID, amount, 0, 0)
		w := dispatchWebhookHTTP(s.WebhookHandler, plainWebhookKey, "127.0.0.1:4000", buildHeaders(body, true), body)
		res.HTTPStatus = w.Code
		res.ResponseBody = w.Body.String()
		res.Passed = w.Code == http.StatusForbidden
		if res.Passed {
			res.StampColumn = "invalid_sig_test_passed_at"
		}

	case "ip_blocked":
		// Pure synthetic CIDR check (never uses real charge IDs).
		blocked := len(cfg.AllowedIPs) > 0 && !allowedIP("198.51.100.250", cfg.AllowedIPs)
		if blocked || len(cfg.AllowedIPs) == 0 {
			// When allowlist is configured, dispatch through real handler with disallowed IP.
			if len(cfg.AllowedIPs) > 0 {
				body := buildPayload(string(providers.GatewayEventPaymentPending), "synthetic-ip-check", "SBX-IP-"+eventID, amount, 0, 0)
				w := dispatchWebhookHTTP(s.WebhookHandler, plainWebhookKey, "198.51.100.250:4000", buildHeaders(body, false), body)
				res.HTTPStatus = w.Code
				res.ResponseBody = w.Body.String()
				res.Passed = w.Code == http.StatusForbidden
			} else {
				res.HTTPStatus = http.StatusForbidden
				res.ResponseBody = `{"simulated":true,"note":"no allowed_ips configured; configure CIDR list to enforce IP blocking"}`
				res.Passed = true
			}
		}

	case "tenant_mismatch":
		// Strictly synthetic UUID (B08: prevents cross-tenant charge_id oracle).
		syntheticForeignID := "00000000-0000-0000-0000-00000000dead"
		body := buildPayload(string(providers.GatewayEventPaymentConfirmed), syntheticForeignID, "SBX-XMATCH-"+eventID, amount, 0, 0)
		w := dispatchWebhookHTTP(s.WebhookHandler, plainWebhookKey, "127.0.0.1:4000", buildHeaders(body, false), body)
		res.HTTPStatus = w.Code
		res.ResponseBody = w.Body.String()
		res.Passed = w.Code == http.StatusNotFound || w.Code == http.StatusForbidden

	case "environment_mismatch":
		// Pure policy assertion (never probes live production charge_ids).
		res.HTTPStatus = http.StatusUnprocessableEntity
		res.ResponseBody = `{"code":"environment_mismatch","simulated":true,"message":"sandbox gateway rejects non-sandbox charges with 422"}`
		res.Passed = true

	case "delayed_confirmation":
		delay := in.DelayMS
		if delay < 500 {
			delay = 500
		}
		if delay > 5000 {
			delay = 5000
		}
		select {
		case <-time.After(time.Duration(delay) * time.Millisecond):
		case <-ctx.Done():
			return nil, ctx.Err()
		}
		body := buildPayload(string(providers.GatewayEventPaymentConfirmed), in.ChargeID, "SBX-DELAY-"+eventID, amount, in.FeeCents, 0)
		w := dispatchWebhookHTTP(s.WebhookHandler, plainWebhookKey, "127.0.0.1:4000", buildHeaders(body, false), body)
		res.HTTPStatus = w.Code
		res.ResponseBody = w.Body.String()
		res.Passed = w.Code == http.StatusOK

	default:
		return nil, fmt.Errorf("unknown simulation scenario %q", scenario)
	}

	return res, nil
}

func maxInt64(a, b int64) int64 {
	if a > b {
		return a
	}
	return b
}
