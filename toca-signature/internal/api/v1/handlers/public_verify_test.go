package handlers_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/toca-signature/internal/api/v1/handlers"
	"github.com/oginoino/toca/toca-signature/internal/domain/envelope"
)

func TestPublicVerifyByContract(t *testing.T) {
	gin.SetMode(gin.TestMode)

	const contractUUID = "6b46de4a-c848-4a06-bf26-5110fd61d49a"
	signedAt := time.Date(2026, 12, 2, 14, 0, 0, 0, time.UTC)

	repo := &fakeRepo{
		envByExternal: map[string]*envelope.SignatureEnvelope{
			"ext-1": {
				ID:         "env-123",
				TenantID:   "tenant-secret",
				ContractID: contractUUID,
				Kind:       envelope.EnvelopeKindContract,
				Status:     envelope.StatusFinished,
				CreatedAt:  signedAt.Add(-time.Hour),
				Documents: []envelope.Document{
					{Filename: "contrato.pdf", SHA256: "abc123sha256"},
				},
				Signers: []envelope.Signer{
					{
						SignerID:            "s1",
						Name:                "Lucas Mendes Barros",
						Email:               "lucas.barros@exemplo.com",
						PhoneNumber:         "+5511999999999",
						Documentation:       "12345678900",
						Role:                envelope.SignerRoleSign,
						Status:              envelope.SignerStatusSigned,
						SignedAt:            &signedAt,
						RequestSignatureKey: "secret-signing-token",
						SigningURL:          "https://sign.example.com/secret-signing-token",
					},
				},
			},
		},
	}

	h := handlers.NewEnvelopeHandler(repo, nil)
	r := gin.New()
	r.GET("/public/signature/verify/:contractId", h.PublicVerifyByContract)

	t.Run("rejects invalid contractId UUID", func(t *testing.T) {
		w := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, "/public/signature/verify/not-a-uuid", nil)
		r.ServeHTTP(w, req)
		if w.Code != http.StatusBadRequest {
			t.Fatalf("status = %d, want 400", w.Code)
		}
	})

	t.Run("returns 404 when contract envelope does not exist", func(t *testing.T) {
		w := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, "/public/signature/verify/11111111-1111-4111-8111-111111111111", nil)
		r.ServeHTTP(w, req)
		if w.Code != http.StatusNotFound {
			t.Fatalf("status = %d, want 404", w.Code)
		}
	})

	t.Run("returns verified summary without exposing PII or signing secrets", func(t *testing.T) {
		w := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, "/public/signature/verify/"+contractUUID, nil)
		r.ServeHTTP(w, req)
		if w.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200; body=%s", w.Code, w.Body.String())
		}
		raw := w.Body.String()
		for _, forbidden := range []string{
			"lucas.barros@exemplo.com",
			"+5511999999999",
			"12345678900",
			"secret-signing-token",
			"tenant-secret",
		} {
			if strings.Contains(raw, forbidden) {
				t.Fatalf("response leaked sensitive value %q: %s", forbidden, raw)
			}
		}

		var envelopeResp struct {
			Success bool                                `json:"success"`
			Data    handlers.PublicVerificationResponse `json:"data"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &envelopeResp); err != nil {
			t.Fatalf("decode response: %v", err)
		}
		if !envelopeResp.Success || !envelopeResp.Data.Verified {
			t.Fatalf("expected verified=true, got %+v", envelopeResp.Data)
		}
		if len(envelopeResp.Data.Signers) != 1 || envelopeResp.Data.Signers[0].EmailHint != "lu***@ex***.com" {
			t.Fatalf("unexpected signer hint: %+v", envelopeResp.Data.Signers)
		}
		if len(envelopeResp.Data.Documents) != 1 || envelopeResp.Data.Documents[0].SHA256 != "abc123sha256" {
			t.Fatalf("unexpected document hash: %+v", envelopeResp.Data.Documents)
		}
	})
}
