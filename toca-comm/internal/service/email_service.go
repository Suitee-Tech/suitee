package service

import (
	"context"
	"fmt"

	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/resend/resend-go/v2"
)

type EmailService struct {
	client *resend.Client
	cfg    config.EmailConfig
}

func NewEmailService(cfg config.EmailConfig) *EmailService {
	client := resend.NewClient(cfg.ResendAPIKey)
	return &EmailService{
		client: client,
		cfg:    cfg,
	}
}

func (s *EmailService) SendWelcomeEmail(ctx context.Context, email, name, appURL string) error {
	params := &resend.SendEmailRequest{
		From:    s.cfg.FromAddress,
		To:      []string{email},
		Subject: "Bem-vindo(a) à Suitee!",
		Html:    fmt.Sprintf("<p>Olá %s,</p><p>Bem-vindo(a) à Suitee. Acesse sua conta em <a href=\"%s\">%s</a>.</p>", name, appURL, appURL),
	}

	sent, err := s.client.Emails.SendWithContext(ctx, params)
	if err != nil {
		return err
	}
	logger.Info("Welcome email sent", "id", sent.Id, "to", email)
	return nil
}

func (s *EmailService) SendPasswordResetEmail(ctx context.Context, email, resetURL string) error {
	params := &resend.SendEmailRequest{
		From:    s.cfg.FromAddress,
		To:      []string{email},
		Subject: "Redefinição de Senha - Suitee",
		Html:    fmt.Sprintf("<p>Você solicitou a redefinição de senha.</p><p>Clique no link abaixo para criar uma nova senha:</p><p><a href=\"%s\">Redefinir Senha</a></p><p>Se não foi você, apenas ignore este e-mail.</p>", resetURL),
	}

	sent, err := s.client.Emails.SendWithContext(ctx, params)
	if err != nil {
		return err
	}
	logger.Info("Password reset email sent", "id", sent.Id, "to", email)
	return nil
}

func (s *EmailService) SendInvitationEmail(ctx context.Context, email, companyName, inviteURL string) error {
	params := &resend.SendEmailRequest{
		From:    s.cfg.FromAddress,
		To:      []string{email},
		Subject: fmt.Sprintf("Convite para participar da empresa %s na Suitee", companyName),
		Html:    fmt.Sprintf("<p>Você foi convidado(a) para participar da empresa <strong>%s</strong>.</p><p>Clique no link abaixo para aceitar o convite:</p><p><a href=\"%s\">Aceitar Convite</a></p>", companyName, inviteURL),
	}

	sent, err := s.client.Emails.SendWithContext(ctx, params)
	if err != nil {
		return err
	}
	logger.Info("Invitation email sent", "id", sent.Id, "to", email)
	return nil
}
