package service

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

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

// sendTemplateEmail sends an email using Resend Templates via raw HTTP since the Go SDK
// might not fully support template_id and variables in the version currently installed.
func (s *EmailService) sendTemplateEmail(ctx context.Context, to, templateID string, variables map[string]interface{}) error {
	payload := map[string]interface{}{
		"from": s.cfg.FromAddress,
		"to":   []string{to},
		"template": map[string]interface{}{
			"id":        templateID,
			"variables": variables,
		},
	}

	payloadBytes, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("failed to marshal template email payload: %w", err)
	}

	req, err := http.NewRequestWithContext(ctx, "POST", "https://api.resend.com/emails", bytes.NewReader(payloadBytes))
	if err != nil {
		return fmt.Errorf("failed to create request: %w", err)
	}

	req.Header.Set("Authorization", "Bearer "+s.cfg.ResendAPIKey)
	req.Header.Set("Content-Type", "application/json")

	client := &http.Client{Timeout: 10 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("failed to send template email: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 400 {
		var errResp map[string]interface{}
		if err := json.NewDecoder(resp.Body).Decode(&errResp); err == nil {
			return fmt.Errorf("resend api error (status %d): %v", resp.StatusCode, errResp)
		}
		return fmt.Errorf("resend api error: status %d", resp.StatusCode)
	}

	var successResp struct {
		ID string `json:"id"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&successResp); err == nil {
		logger.Info("Template email sent successfully", "id", successResp.ID, "to", to, "template_id", templateID)
	} else {
		logger.Info("Template email sent successfully", "to", to, "template_id", templateID)
	}

	return nil
}

func (s *EmailService) SendWelcomeEmail(ctx context.Context, email, name, appURL string) error {
	// Template ID: fc0c800d-ebad-46bf-96f5-279b9f08ef5b
	variables := map[string]interface{}{
		"NAME":       name,
		"SUITEE_URL": appURL,
	}
	return s.sendTemplateEmail(ctx, email, "fc0c800d-ebad-46bf-96f5-279b9f08ef5b", variables)
}

func (s *EmailService) SendPasswordResetEmail(ctx context.Context, email, resetURL string) error {
	// Template ID: 91bf153d-a3d5-4f84-af68-9e49ee710613
	variables := map[string]interface{}{
		"SUITEE_URL": resetURL,
	}
	if err := s.sendTemplateEmail(ctx, email, "91bf153d-a3d5-4f84-af68-9e49ee710613", variables); err == nil {
		return nil
	}

	htmlContent := s.buildEmailHTML(
		"Recuperação de senha",
		"<p style='margin: 0 0 24px 0; font-size: 16px; color: #4b5563; line-height: 1.6;'>Recebemos uma solicitação para redefinir sua senha. Clique no botão abaixo para criar uma nova senha.</p>",
		"Redefinir senha",
		resetURL,
		"Se você não solicitou a redefinição de senha, ignore este e-mail.",
	)
	return s.SendRawEmail(ctx, email, "Recuperação de senha", htmlContent)
}

func (s *EmailService) SendInvitationEmail(ctx context.Context, email, companyName, inviteURL string) error {
	// Template ID: 0551da37-6822-4675-b08f-9d2b9d0ee87b
	variables := map[string]interface{}{
		"NAME":         "Convidado(a)",
		"COMPANY_NAME": companyName,
		"SUITEE_URL":   inviteURL,
	}
	return s.sendTemplateEmail(ctx, email, "0551da37-6822-4675-b08f-9d2b9d0ee87b", variables)
}

// SendClientInvitationEmail sends an email to the client with a magic link
func (s *EmailService) SendClientInvitationEmail(ctx context.Context, to, name string) error {
	base := strings.TrimRight(s.resolvePortalBase(), "/")
	if base == "" {
		logger.Error("FRONTEND_URL not configured; cannot build portal invite link")
		return fmt.Errorf("FRONTEND_URL not configured")
	}
	portalURL := base + "/portal/login?email=" + url.QueryEscape(to)

	htmlContent := s.buildEmailHTML(
		"Você foi convidado para o Portal do Cliente",
		fmt.Sprintf("<p style='margin: 0 0 24px 0; font-size: 16px; color: #4b5563; line-height: 1.6;'>Olá <strong>%s</strong>,</p><p style='margin: 0 0 32px 0; font-size: 16px; color: #4b5563; line-height: 1.6;'>Você foi convidado para acompanhar seu processo. Acesse o portal clicando no botão abaixo:</p>", name),
		"Acessar Portal",
		portalURL,
		"Se você desconhece este convite, por favor, ignore esta mensagem. Para suporte, entre em contato com a imobiliária responsável.",
	)

	params := &resend.SendEmailRequest{
		From:    s.cfg.FromAddress,
		To:      []string{to},
		Subject: "Você foi convidado para o Portal do Cliente",
		Html:    htmlContent,
	}

	_, err := s.client.Emails.Send(params)
	if err != nil {
		logger.Error("Failed to send client invitation email", "error", err)
		return err
	}

	return nil
}

// frontendLink builds an absolute URL for a relative app path (e.g.
// "/parcerias") using the configured frontend base (FRONTEND_URL). When no
// base is configured it returns the relative path unchanged — the email still
// renders, the link is just relative (best-effort, mirrors how other emails
// degrade when FRONTEND_URL is missing).
func (s *EmailService) frontendLink(path string) string {
	base := strings.TrimRight(s.resolvePortalBase(), "/")
	if base == "" {
		return path
	}
	if path == "" {
		return base
	}
	if !strings.HasPrefix(path, "/") {
		path = "/" + path
	}
	return base + path
}

func (s *EmailService) resolvePortalBase() string {
	if v := os.Getenv("FRONTEND_URL"); v != "" {
		return v
	}
	if s.cfg.FrontendURL != "" {
		return s.cfg.FrontendURL
	}

	if v := os.Getenv("PORTAL_URL"); v != "" {
		logger.Warn("PORTAL_URL is deprecated; use FRONTEND_URL")
		return v
	}
	if s.cfg.PortalURL != "" {
		logger.Warn("EmailConfig.PortalURL is deprecated; use FrontendURL")
		return s.cfg.PortalURL
	}
	return ""
}

func (s *EmailService) SendOTPEmail(ctx context.Context, to string, code string) error {
	htmlContent := s.buildEmailHTML(
		"Seu código de acesso",
		fmt.Sprintf("<p style='margin: 0 0 24px 0; font-size: 16px; color: #4b5563; line-height: 1.6;'>Aqui está o seu código de verificação para acessar o Portal do Cliente:</p><div style='background-color: #f3f4f6; border-radius: 8px; padding: 16px; text-align: center; margin-bottom: 32px;'><span style='font-size: 32px; font-weight: 700; color: #111827; letter-spacing: 4px;'>%s</span></div>", code),
		"", // No button
		"",
		"Este código é válido por 10 minutos. Se você não solicitou este acesso, por favor, ignore esta mensagem.",
	)

	params := &resend.SendEmailRequest{
		From:    s.cfg.FromAddress,
		To:      []string{to},
		Subject: "Seu código de acesso",
		Html:    htmlContent,
	}

	_, err := s.client.Emails.Send(params)
	if err != nil {
		logger.Error("Failed to send otp email", "error", err)
		return err
	}

	return nil
}

func (s *EmailService) SendRawEmail(ctx context.Context, to string, subject string, html string) error {
	params := &resend.SendEmailRequest{
		From:    s.cfg.FromAddress,
		To:      []string{to},
		Subject: subject,
		Html:    html,
	}

	_, err := s.client.Emails.Send(params)
	if err != nil {
		logger.Error("Failed to send raw email", "error", err)
		return err
	}
	return nil
}

func (s *EmailService) buildEmailHTML(title, bodyContent, btnText, btnURL, disclaimer string) string {
	btnHTML := ""
	if btnText != "" && btnURL != "" {
		btnHTML = fmt.Sprintf(`
                    <table role="presentation" width="100%%" cellpadding="0" cellspacing="0" style="margin: 0 0 32px 0;">
                      <tr>
                        <td align="center">
                          <table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse: separate; width: auto;">
                            <tr>
                              <td align="center" bgcolor="#1C905B" style="border-radius: 8px;">
                                <a class="btn" href="%s" target="_blank" style="display: block; box-sizing: border-box; max-width: 100%%; padding: 14px 28px; font-size: 16px; font-weight: 600; color: #ffffff; text-decoration: none; border-radius: 8px; background-color: #1C905B; border: 1px solid #1C905B; mso-padding-alt: 14px 28px; white-space: normal; word-break: break-word;">
                                  %s
                                </a>
                              </td>
                            </tr>
                          </table>
                        </td>
                      </tr>
                    </table>`, btnURL, btnText)
	}

	return fmt.Sprintf(`<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>%s</title>
  <!--[if mso]>
  <style type="text/css">
    body, table, td {font-family: Arial, Helvetica, sans-serif !important;}
  </style>
  <![endif]-->
  <style>
    body { margin: 0; padding: 0; background-color: #f9fafb; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; -webkit-font-smoothing: antialiased; word-break: break-word; }
    table { border-spacing: 0; border-collapse: collapse; width: 100%%; table-layout: fixed; }
    td { padding: 0; word-break: break-word; }
    img { border: 0; max-width: 100%%; height: auto; }
    .wrapper { width: 100%%; table-layout: fixed; background-color: #f9fafb; padding-bottom: 60px; }
    .container { max-width: 600px; margin: 0 auto; width: 100%%; }
    .card { background-color: #ffffff; border-radius: 12px; border: 1px solid #e5e7eb; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05); }
    .content-pad { padding: 40px 32px; }
    @media screen and (max-width: 600px) {
      .content-pad { padding: 32px 20px !important; }
      .container { width: 100%% !important; max-width: 100%% !important; }
      .btn { display: block !important; width: 100%% !important; box-sizing: border-box !important; text-align: center !important; }
      body { padding: 20px 10px !important; }
    }
  </style>
</head>
<body style="background-color: #f9fafb; margin: 0; padding: 40px 20px;">
  <table role="presentation" class="wrapper">
    <tr>
      <td align="center">
        <table role="presentation" class="container" style="max-width: 600px; margin: 0 auto;">
          <tr>
            <td align="center" style="padding-bottom: 24px;">
              <img src="https://suitee.com.br/assets/suitee-logo-njRlsqG-.png" alt="Suitee Logo" width="160" style="display: block; width: 160px; max-width: 100%%; height: auto;">
            </td>
          </tr>
          <tr>
            <td class="card" style="background-color: #ffffff; border-radius: 12px; border: 1px solid #e5e7eb;">
              <table role="presentation" style="width: 100%%;">
                <tr>
                  <td class="content-pad" style="padding: 40px 32px;">
                    <h1 style="margin: 0 0 16px 0; font-size: 24px; font-weight: 700; color: #111827; line-height: 1.25;">
                      %s
                    </h1>
                    %s
                    %s
                    <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 0 0 24px 0;">
                    <p style="margin: 0; font-size: 14px; color: #6b7280; line-height: 1.5;">
                      %s
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding-top: 32px; padding-bottom: 32px;">
              <p style="margin: 0 0 8px 0; font-size: 12px; color: #9ca3af; line-height: 1.5;">
                &copy; %d Suitee Inteligência Imobiliária. Todos os direitos reservados.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`, title, title, bodyContent, btnHTML, disclaimer, time.Now().Year())
}
