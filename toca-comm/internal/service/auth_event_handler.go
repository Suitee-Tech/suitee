package service

import (
	"context"
	"encoding/json"

	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/logger"
)

type AuthEventHandler struct {
	emailService *EmailService
}

func NewAuthEventHandler(emailService *EmailService) *AuthEventHandler {
	return &AuthEventHandler{
		emailService: emailService,
	}
}

// UserRegisteredEvent matches toca-auth domain events
type UserRegisteredEvent struct {
	Email     string `json:"email"`
	FirstName string `json:"first_name"`
	TenantID  string `json:"tenant_id"`
	AppURL    string `json:"app_url"`
}

func (h *AuthEventHandler) HandleUserRegistered(ctx context.Context, event events.Event) error {
	payloadBytes, err := json.Marshal(event.Payload())
	if err != nil {
		return err
	}

	var data UserRegisteredEvent
	if err := json.Unmarshal(payloadBytes, &data); err != nil {
		return err
	}

	logger.Info("Processing user registered event", "email", data.Email)
	return h.emailService.SendWelcomeEmail(ctx, data.Email, data.FirstName, data.AppURL)
}

type PasswordResetRequestedEvent struct {
	Email    string `json:"email"`
	Token    string `json:"token"`
	ResetURL string `json:"reset_url"`
}

func (h *AuthEventHandler) HandlePasswordResetRequested(ctx context.Context, event events.Event) error {
	payloadBytes, err := json.Marshal(event.Payload())
	if err != nil {
		return err
	}

	var data PasswordResetRequestedEvent
	if err := json.Unmarshal(payloadBytes, &data); err != nil {
		return err
	}

	logger.Info("Processing password reset event", "email", data.Email)
	return h.emailService.SendPasswordResetEmail(ctx, data.Email, data.ResetURL)
}

type InvitationCreatedEvent struct {
	Email       string `json:"email"`
	CompanyID   string `json:"company_id"`
	CompanyName string `json:"company_name"`
	Role        string `json:"role"`
	Token       string `json:"token"`
	InviteURL   string `json:"invite_url"`
}

func (h *AuthEventHandler) HandleInvitationCreated(ctx context.Context, event events.Event) error {
	payloadBytes, err := json.Marshal(event.Payload())
	if err != nil {
		return err
	}

	var data InvitationCreatedEvent
	if err := json.Unmarshal(payloadBytes, &data); err != nil {
		return err
	}

	logger.Info("Processing invitation event", "email", data.Email)
	return h.emailService.SendInvitationEmail(ctx, data.Email, data.CompanyName, data.InviteURL)
}

type OTPRequestedEvent struct {
	Contact string `json:"contact"`
	Method  string `json:"method"`
	Code    string `json:"code"`
}

func (h *AuthEventHandler) HandleOTPRequested(ctx context.Context, event events.Event) error {
	payloadBytes, err := json.Marshal(event.Payload())
	if err != nil {
		return err
	}

	var data OTPRequestedEvent
	if err := json.Unmarshal(payloadBytes, &data); err != nil {
		return err
	}

	logger.Info("Processing OTP request event", "contact", data.Contact, "method", data.Method)
	if data.Method == "email" {
		return h.emailService.SendOTPEmail(ctx, data.Contact, data.Code)
	}
	// Future: implement WhatsApp OTP
	logger.Info("WhatsApp OTP not yet implemented", "contact", data.Contact)
	return nil
}

type ClientInvitedEvent struct {
	Email      string `json:"email"`
	ClientName string `json:"name"`
	Phone      string `json:"phone"`
}

func (h *AuthEventHandler) HandleClientInvited(ctx context.Context, event events.Event) error {
	payloadBytes, err := json.Marshal(event.Payload())
	if err != nil {
		return err
	}

	var data ClientInvitedEvent
	if err := json.Unmarshal(payloadBytes, &data); err != nil {
		return err
	}

	logger.Info("Processing client invited event", "email", data.Email)
	return h.emailService.SendClientInvitationEmail(ctx, data.Email, data.ClientName)
}
