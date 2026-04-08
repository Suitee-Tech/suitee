package service

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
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
	return s.sendTemplateEmail(ctx, email, "91bf153d-a3d5-4f84-af68-9e49ee710613", variables)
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
