package service

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"golang.org/x/crypto/bcrypt"

	"github.com/oginoino/toca-auth/internal/app"
	"github.com/oginoino/toca-auth/internal/domain/auth"
	domainevents "github.com/oginoino/toca-auth/internal/domain/events"
	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/logger"
)

type PasswordService struct {
	credentialRepo    auth.Repository
	passwordResetRepo auth.PasswordResetRepository
	authService       *AuthService
	eventBus          events.EventBus
	config            *app.Config
}

func NewPasswordService(
	credRepo auth.Repository,
	pwdResetRepo auth.PasswordResetRepository,
	authSvc *AuthService,
	eventBus events.EventBus,
	cfg *app.Config,
) *PasswordService {
	return &PasswordService{
		credentialRepo:    credRepo,
		passwordResetRepo: pwdResetRepo,
		authService:       authSvc,
		eventBus:          eventBus,
		config:            cfg,
	}
}

func (s *PasswordService) ForgotPassword(ctx context.Context, req *auth.ForgotPasswordRequest) error {
	if s.authService == nil || s.authService.supabaseAuth == nil {
		return nil
	}

	// O link precisa cair na TELA DE REDEFINIÇÃO, não no login.
	//
	// O Supabase devolve a sessão de recuperação no fragmento da URL
	// (#access_token=...&type=recovery) da página de redirect. Apontando para
	// /login, o usuário via o formulário de login com os tokens ignorados no
	// fragmento — o "link não abre a redefinição" relatado. A tela
	// /reset-password lê esse fragmento via getRecoverySessionFromUrl.
	redirectTo := ""
	if s.config.FrontendURL != "" {
		base := strings.TrimRight(s.config.FrontendURL, "/")
		redirectTo = fmt.Sprintf("%s/reset-password", base)
	}

	resetURL, err := s.authService.supabaseAuth.GenerateRecoveryLink(ctx, req.Email, redirectTo)
	if err != nil || resetURL == "" {
		return nil
	}

	logger.Info("Password reset link generated", "email", req.Email)

	published := false
	if s.eventBus != nil {
		eventPayload := domainevents.PasswordResetRequestedEvent{
			Email:    req.Email,
			Token:    "",
			ResetURL: resetURL,
		}
		if err := s.eventBus.Publish(ctx, eventPayload); err != nil {
			logger.Error("Failed to publish password reset event", "error", err)
		} else {
			published = true
		}
	}

	if !published {
		html := fmt.Sprintf("<p>Para redefinir sua senha, clique no link abaixo:</p><p><a href=\"%s\" target=\"_blank\" rel=\"noreferrer\">Redefinir senha</a></p><p>Se você não solicitou, ignore este e-mail.</p>", resetURL)
		comm := clients.NewCommClient()
		if err := comm.SendNotification(ctx, clients.SendNotificationRequest{
			Type:      "EMAIL",
			Recipient: req.Email,
			Subject:   "Recuperação de senha",
			Content:   html,
		}); err != nil {
			logger.Error("Failed to send password reset email fallback", "error", err)
		}
	}

	return nil
}

func (s *PasswordService) ResetPassword(ctx context.Context, req *auth.ResetPasswordRequest) error {
	// 1. Get Token
	resetToken, err := s.passwordResetRepo.GetByToken(ctx, req.Token)
	if err != nil {
		return err
	}
	if resetToken == nil {
		return errors.New("invalid token")
	}

	// 2. Validate Token
	if resetToken.Used {
		return errors.New("token already used")
	}
	if time.Now().After(resetToken.ExpiresAt) {
		return errors.New("token expired")
	}

	// 3. Validate password complexity and update
	if err := auth.ValidatePasswordComplexity(req.NewPassword); err != nil {
		return err
	}
	hashedPassword, err := bcrypt.GenerateFromPassword([]byte(req.NewPassword), s.config.BcryptCost)
	if err != nil {
		return fmt.Errorf("failed to hash password: %w", err)
	}

	if err := s.credentialRepo.UpdatePassword(ctx, resetToken.Email, string(hashedPassword)); err != nil {
		return err
	}

	// 4. Mark Token as Used
	if err := s.passwordResetRepo.MarkAsUsed(ctx, req.Token); err != nil {
		return err
	}

	// 5. Invalidate all existing sessions (security: password was reset)
	cred, credErr := s.credentialRepo.GetByEmail(ctx, resetToken.Email)
	if credErr == nil && cred != nil {
		_ = s.authService.LogoutAll(ctx, cred.AccountID)
	}

	return nil
}

func (s *PasswordService) VerifyPasswordResetToken(ctx context.Context, token string) (bool, error) {
	resetReq, err := s.passwordResetRepo.GetByToken(ctx, token)
	if err != nil {
		return false, err
	}
	if resetReq == nil {
		return false, nil
	}

	if resetReq.ExpiresAt.Before(time.Now()) {
		return false, nil
	}
	if resetReq.Used {
		return false, nil
	}

	return true, nil
}

func (s *PasswordService) ChangePassword(ctx context.Context, accountID, currentPwd, newPwd string) error {
	cred, err := s.credentialRepo.GetByAccountID(ctx, accountID)
	if err != nil {
		return err
	}
	if cred == nil {
		return errors.New("credential not found")
	}

	if err := bcrypt.CompareHashAndPassword([]byte(cred.PasswordHash), []byte(currentPwd)); err != nil {
		return errors.New("invalid current password")
	}

	if err := auth.ValidatePasswordComplexity(newPwd); err != nil {
		return err
	}

	hashedPassword, err := bcrypt.GenerateFromPassword([]byte(newPwd), s.config.BcryptCost)
	if err != nil {
		return fmt.Errorf("failed to hash new password: %w", err)
	}

	if err := s.credentialRepo.UpdatePassword(ctx, cred.Email, string(hashedPassword)); err != nil {
		return err
	}

	// Invalidate all sessions after password change
	_ = s.authService.LogoutAll(ctx, accountID)
	return nil
}
