package clients

import (
	"context"
	"net/http"
	"testing"

	appCtx "github.com/oginoino/toca/pkg/context"
)

// Regressão da migração de credencial interna: enquanto INTERNAL_CALLER_KEY não
// existir, nada muda (chave compartilhada); quando existir, ela é a chave
// apresentada nas chamadas internas.
func TestInternalCallerKeyPrecedence(t *testing.T) {
	t.Setenv("INTERNAL_API_KEY", "chave-compartilhada")
	t.Setenv("INTERNAL_CALLER_KEY", "")
	if got := internalCallerKey(); got != "chave-compartilhada" {
		t.Errorf("sem INTERNAL_CALLER_KEY: %q, want chave-compartilhada", got)
	}

	t.Setenv("INTERNAL_CALLER_KEY", "chave-do-deal")
	if got := internalCallerKey(); got != "chave-do-deal" {
		t.Errorf("com INTERNAL_CALLER_KEY: %q, want chave-do-deal", got)
	}

	// Espaços não podem virar uma credencial "válida" por acidente.
	t.Setenv("INTERNAL_CALLER_KEY", "   ")
	if got := internalCallerKey(); got != "chave-compartilhada" {
		t.Errorf("INTERNAL_CALLER_KEY em branco deveria cair para a compartilhada: %q", got)
	}
}

func TestAttachInternalAuthHeadersIfTarget(t *testing.T) {
	t.Setenv("INTERNAL_CALLER_KEY", "secret-caller")
	ctx := appCtx.WithAuthToken(context.Background(), "user-jwt")

	// Matching internal service target receives internal key, tenant header, and JWT.
	internalReq, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://toca-signature:8088/api/v1/signature/internal/documenso/signed-pdf/env-1", nil)
	if err != nil {
		t.Fatal(err)
	}
	AttachInternalAuthHeadersIfTarget(ctx, internalReq, "http://toca-signature:8088", "tenant-1")
	if got := internalReq.Header.Get("X-Internal-Key"); got != "secret-caller" {
		t.Errorf("X-Internal-Key = %q, want secret-caller", got)
	}
	if got := internalReq.Header.Get("X-Tenant-Id"); got != "tenant-1" {
		t.Errorf("X-Tenant-Id = %q, want tenant-1", got)
	}
	if got := internalReq.Header.Get("Authorization"); got != "Bearer user-jwt" {
		t.Errorf("Authorization = %q, want Bearer user-jwt", got)
	}

	// External origin (e.g. Clicksign S3) must NEVER receive internal credentials.
	extReq, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://clicksign-s3.example.com/signed/env-1.pdf", nil)
	if err != nil {
		t.Fatal(err)
	}
	AttachInternalAuthHeadersIfTarget(ctx, extReq, "http://toca-signature:8088", "tenant-1")
	if got := extReq.Header.Get("X-Internal-Key"); got != "" {
		t.Errorf("external request must not carry X-Internal-Key, got %q", got)
	}
	if got := extReq.Header.Get("X-Tenant-Id"); got != "" {
		t.Errorf("external request must not carry X-Tenant-Id, got %q", got)
	}
	if got := extReq.Header.Get("Authorization"); got != "" {
		t.Errorf("external request must not carry Authorization, got %q", got)
	}
}
