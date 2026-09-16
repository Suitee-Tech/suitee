package service

import (
	"context"
	"strings"
	"testing"

	"github.com/oginoino/toca-auth/internal/app"
	"github.com/oginoino/toca-auth/internal/domain/auth"
)

// O link de recuperação precisa cair na TELA DE REDEFINIÇÃO.
//
// O Supabase anexa a sessão de recuperação no fragmento da URL
// (#access_token=...&type=recovery) da página de redirect. Quando o alvo era
// /login, o usuário via o formulário de login e os tokens ficavam ignorados no
// fragmento — exatamente o "o link não carrega a tela de redefinir senha".
func TestForgotPasswordRedirectsToResetPasswordPage(t *testing.T) {
	fake := &fakeSupabase{}
	cfg := &app.Config{FrontendURL: "http://localhost:3000"}
	authSvc := &AuthService{config: cfg, supabaseAuth: fake}
	svc := NewPasswordService(nil, nil, authSvc, nil, cfg)

	if err := svc.ForgotPassword(context.Background(), &auth.ForgotPasswordRequest{Email: "usuario@example.com"}); err != nil {
		t.Fatalf("ForgotPassword: %v", err)
	}

	// O fake devolve redirectTo + fragmento de recuperação.
	if !strings.HasPrefix(fake.recoveryLink, "http://localhost:3000/reset-password#") {
		t.Fatalf("link = %q, want base .../reset-password com o fragmento de recuperação", fake.recoveryLink)
	}
	if !strings.Contains(fake.recoveryLink, "type=recovery") {
		t.Fatalf("link sem type=recovery: %q", fake.recoveryLink)
	}
}

// Barra final na configuração não pode gerar "//reset-password".
func TestForgotPasswordNormalizesTrailingSlash(t *testing.T) {
	fake := &fakeSupabase{}
	cfg := &app.Config{FrontendURL: "http://localhost:3000/"}
	authSvc := &AuthService{config: cfg, supabaseAuth: fake}
	svc := NewPasswordService(nil, nil, authSvc, nil, cfg)

	if err := svc.ForgotPassword(context.Background(), &auth.ForgotPasswordRequest{Email: "usuario@example.com"}); err != nil {
		t.Fatalf("ForgotPassword: %v", err)
	}
	if strings.Contains(fake.recoveryLink, "//reset-password") {
		t.Fatalf("barra duplicada no link: %q", fake.recoveryLink)
	}
}
