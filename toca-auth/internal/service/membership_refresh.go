package service

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"

	supabaseauth "github.com/oginoino/toca-auth/internal/infrastructure/supabase"
	"github.com/oginoino/toca/pkg/logger"
)

// P0/A15 (reauditoria de 2026-09-20) — revogação DURÁVEL de vínculo.
//
// O mecanismo do A15 grava uma marca no Redis com TTL (default 1h) e o
// middleware a consulta a cada requisição. Isso protege a janela do token
// VIGENTE, mas não o que vem depois: a remoção não limpa o `app_metadata` do
// Supabase e `RefreshToken` apenas repassava o refresh ao GoTrue. Passada a
// hora, o ex-membro chamava `POST /auth/refresh`, recebia um token novo com o
// `app_metadata` antigo (tenant + papel) e voltava a entrar. A janela real era
// a vida do refresh token, não o TTL — ou seja, remover um membro não revogava
// nada de forma durável.
//
// A correção não estende a marca: revalida o VÍNCULO na origem (o documento da
// empresa), que não expira. Remoção (fora da lista de membros) e suspensão
// (`is_active: false`) caem as duas aqui.
var ErrMembershipNoLongerActive = errors.New("membership revoked: sign in again")

// accessTokenContext lê (tenant, conta) do payload do access token recém-emitido
// pelo Supabase.
//
// A assinatura NÃO é verificada aqui de propósito. Este token não está sendo
// autenticado — ele acabou de chegar do Supabase, por TLS, dentro desta mesma
// chamada — e a decisão é apenas "devolver ou não este par ao cliente". Quem
// autentica continua sendo `pkg/auth.Middleware`, que verifica a assinatura em
// cada serviço.
func accessTokenContext(accessToken string) (tenantID, accountID string, ok bool) {
	parts := strings.Split(accessToken, ".")
	if len(parts) != 3 {
		return "", "", false
	}
	payload, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return "", "", false
	}
	var claims struct {
		Sub         string `json:"sub"`
		AppMetadata struct {
			TenantID  string `json:"tenant_id"`
			AccountID string `json:"account_id"`
		} `json:"app_metadata"`
	}
	if err := json.Unmarshal(payload, &claims); err != nil {
		return "", "", false
	}
	accountID = strings.TrimSpace(claims.AppMetadata.AccountID)
	if accountID == "" {
		accountID = strings.TrimSpace(claims.Sub)
	}
	return strings.TrimSpace(claims.AppMetadata.TenantID), accountID, true
}

// assertMembershipOnRefresh recusa o refresh quando o vínculo que o token
// carrega não existe mais (membro removido) ou está suspenso.
//
// Falha de leitura NÃO derruba o refresh — mesma razão do fail-open deliberado
// do middleware (indisponibilidade de infraestrutura não pode parar todo o
// tráfego autenticado) — mas fica registrada com evento próprio para alarme.
func (s *AuthService) assertMembershipOnRefresh(ctx context.Context, session *supabaseauth.Session) error {
	if session == nil {
		return nil
	}
	tenantID, accountID, ok := accessTokenContext(session.AccessToken)
	if !ok {
		logger.Warn("auth.refresh_context_unreadable",
			"event", "auth.refresh_context_unreadable",
			"user_id", session.UserID)
		return nil
	}
	// Token pessoal (sem tenant): não há vínculo a revalidar.
	if tenantID == "" || accountID == "" {
		return nil
	}

	active, err := s.membershipActive(ctx, tenantID, accountID)
	if err != nil {
		logger.Warn("auth.refresh_membership_check_failed",
			"event", "auth.refresh_membership_check_failed",
			"tenant_id", tenantID, "account_id", accountID, "error", err)
		return nil
	}
	if !active {
		logger.Warn("auth.refresh_membership_revoked",
			"event", "auth.refresh_membership_revoked",
			"tenant_id", tenantID, "account_id", accountID)
		return ErrMembershipNoLongerActive
	}
	return nil
}

// membershipActive diz se a conta ainda participa da empresa com vínculo ativo.
// O dono pode não constar da lista de membros, então ele é checado à parte.
func (s *AuthService) membershipActive(ctx context.Context, tenantID, accountID string) (bool, error) {
	acc, err := s.accountRepo.GetByID(ctx, tenantID)
	if err != nil {
		return false, err
	}
	if acc == nil || acc.Company == nil {
		return false, nil
	}
	if strings.TrimSpace(acc.Company.OwnerID) == accountID {
		return true, nil
	}
	for _, member := range acc.Company.Members {
		if member.AccountID == accountID {
			return member.Active(), nil
		}
	}
	return false, nil
}
