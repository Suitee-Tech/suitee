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

	t.Run("recovers %20 artifact prefix before contract UUID and supports envelope UUID fallback", func(t *testing.T) {
		const envUUID = "5ba64ede-ea97-46ae-a966-83a87cd0847c"
		repo.envByExternal["ext-env-uuid"] = &envelope.SignatureEnvelope{
			ID:         envUUID,
			TenantID:   "tenant-secret",
			ContractID: "a1b2c3d4-0000-4000-8000-000000000001",
			Kind:       envelope.EnvelopeKindContract,
			Status:     envelope.StatusFinished,
			CreatedAt:  signedAt.Add(-time.Hour),
		}

		for _, tc := range []struct {
			name     string
			path     string
			wantCode int
			wantID   string
		}{
			{
				name:     "20 prefix before valid contract UUID",
				path:     "/public/signature/verify/20" + contractUUID,
				wantCode: http.StatusOK,
				wantID:   contractUUID,
			},
			{
				name:     "envelope UUID fallback",
				path:     "/public/signature/verify/" + envUUID,
				wantCode: http.StatusOK,
				wantID:   "a1b2c3d4-0000-4000-8000-000000000001",
			},
			{
				name:     "descriptive title fragment still rejected",
				path:     "/public/signature/verify/-%20Apartamento%20Bosque%20da%20Sa%C3%BAde",
				wantCode: http.StatusBadRequest,
			},
		} {
			t.Run(tc.name, func(t *testing.T) {
				w := httptest.NewRecorder()
				req := httptest.NewRequest(http.MethodGet, tc.path, nil)
				r.ServeHTTP(w, req)
				if w.Code != tc.wantCode {
					t.Fatalf("status = %d, want %d; body=%s", w.Code, tc.wantCode, w.Body.String())
				}
				if tc.wantID != "" && !strings.Contains(w.Body.String(), tc.wantID) {
					t.Fatalf("expected %q in response body %s", tc.wantID, w.Body.String())
				}
			})
		}
	})
}

func TestResolveDocumensoContractID(t *testing.T) {
	const contractUUID = "b3a352d4-83dc-4209-92d0-fe70c684d2aa"
	repo := &fakeRepo{
		envByExternal: map[string]*envelope.SignatureEnvelope{
			"envelope_zbiuabdmyvxuavvi": {
				ID:                 "5ba64ede-ea97-46ae-a966-83a87cd0847c",
				ExternalEnvelopeID: "envelope_zbiuabdmyvxuavvi",
				ContractID:         contractUUID,
			},
		},
	}

	// Never treat descriptive titles like "Contrato - Apartamento ..." as a contract ID.
	if got := handlers.ResolveDocumensoContractID(t.Context(), "", "missing-ext", "Contrato - Apartamento Bosque da Saúde", repo); got != "" {
		t.Fatalf("got %q for descriptive title without UUID, want empty", got)
	}
	if got := handlers.ResolveDocumensoContractID(t.Context(), "", "envelope_zbiuabdmyvxuavvi", "Contrato - Apartamento Bosque da Saúde", repo); got != contractUUID {
		t.Fatalf("repo lookup got %q, want %s", got, contractUUID)
	}
	if got := handlers.ResolveDocumensoContractID(t.Context(), "", "missing-ext", "Distrato "+contractUUID, repo); got != contractUUID {
		t.Fatalf("title UUID extraction got %q, want %s", got, contractUUID)
	}
	// Spoofed query parameter must be ignored in favor of envelope repository.
	const spoofedUUID = "11111111-1111-4111-8111-111111111111"
	if got := handlers.ResolveDocumensoContractID(t.Context(), spoofedUUID, "envelope_zbiuabdmyvxuavvi", "Contrato - Apartamento", repo); got != contractUUID {
		t.Fatalf("spoofed queryContractID must be ignored; got %q, want %s", got, contractUUID)
	}
	if got := handlers.ResolveDocumensoContractID(t.Context(), spoofedUUID, "missing-ext", "Contrato sem UUID", repo); got != "" {
		t.Fatalf("spoofed queryContractID without matching envelope must return empty, got %q", got)
	}
}
